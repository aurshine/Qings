using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Xml;
using System.Xml.Linq;
using Microsoft.Win32;

// Installation identity is owned by Velopack's registry entry and sq.version.
// This entry point only chooses a path and invokes the existing installer.
public sealed class InstallConfig {
  public string Id, Title, Version, MainExe, PayloadHash;
  public static InstallConfig Load() {
    using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream("installer.xml")) {
      var xml = XDocument.Load(input).Root;
      return new InstallConfig {
        Id = xml.Element("Id").Value, Title = xml.Element("Title").Value,
        Version = xml.Element("Version").Value, MainExe = xml.Element("MainExe").Value,
        PayloadHash = (string)xml.Element("PayloadHash")
      };
    }
  }
}

public static class InstallPaths {
  public static string Normalize(string path) {
    if (String.IsNullOrWhiteSpace(path) || path.IndexOf('"') >= 0 || !Path.IsPathRooted(path)
        || path.StartsWith(@"\\") || path.Length < 4 || path[1] != ':' || path[2] != '\\')
      throw new IOException("请选择本机磁盘上的完整安装路径。");
    var full = Path.GetFullPath(path).TrimEnd('\\');
    if (full.Length <= 3) throw new IOException("不能直接安装到磁盘根目录，请选择专用文件夹。");
    if (full.IndexOf(':', 2) >= 0) throw new IOException("安装路径无效。");
    for (var current = new DirectoryInfo(full); current != null; current = current.Parent) {
      if (current.Exists && (current.Attributes & FileAttributes.ReparsePoint) != 0)
        throw new IOException("安装目录不能经过符号链接或目录联接，请选择普通文件夹。");
    }
    return full;
  }

  public static bool Same(string first, string second) {
    return String.Equals(Normalize(first), Normalize(second), StringComparison.OrdinalIgnoreCase);
  }

  public static string InstalledVersion(string root, InstallConfig config) {
    var manifest = Path.Combine(root, "current", "sq.version");
    if (!File.Exists(manifest) || !File.Exists(Path.Combine(root, "Update.exe"))) return null;
    if (new FileInfo(manifest).Length > 65536) return null;
    var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null };
    using (var reader = XmlReader.Create(manifest, settings)) {
      var doc = XDocument.Load(reader);
      var metadata = doc.Descendants().FirstOrDefault(node => node.Name.LocalName == "metadata");
      if (metadata == null) return null;
      var id = metadata.Elements().FirstOrDefault(node => node.Name.LocalName == "id");
      var version = metadata.Elements().FirstOrDefault(node => node.Name.LocalName == "version");
      return id != null && id.Value == config.Id && version != null ? version.Value : null;
    }
  }

  public static string Existing(InstallConfig config) {
    string found = null;
    foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 }) {
      using (var hive = RegistryKey.OpenBaseKey(RegistryHive.CurrentUser, view))
      using (var key = hive.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + config.Id)) {
        var recorded = key == null ? null : key.GetValue("InstallLocation") as string;
        if (String.IsNullOrEmpty(recorded)) continue;
        var path = Normalize(recorded);
        // Stale registration may be replaced, but never overwrite unrelated files.
        if (Directory.Exists(path) && InstalledVersion(path, config) == null
            && Directory.EnumerateFileSystemEntries(path).Any())
          throw new IOException("安装记录对应的目录不属于当前应用，请先检查或卸载旧安装。");
        if (found != null && !Same(found, path))
          throw new IOException("检测到多个不同的安装位置，请先卸载多余副本。");
        found = path;
      }
    }
    var defaultPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), config.Id);
    if (found == null && InstalledVersion(defaultPath, config) != null) found = defaultPath;
    return found;
  }

  public static string Validate(string path, string existing, InstallConfig config) {
    var full = Normalize(path);
    if (existing != null && !Same(full, existing))
      throw new IOException("已检测到安装，请沿用原位置；更换位置前请先卸载原程序。");
    var version = InstalledVersion(full, config);
    if (Directory.Exists(full) && Directory.EnumerateFileSystemEntries(full).Any() && version == null)
      throw new IOException("此文件夹已有其他文件，请选择空文件夹，避免覆盖文稿或其他程序。");
    if (version != null && new Version(version) > new Version(config.Version))
      throw new IOException("已安装的版本更新，不能用此安装包降级。");
    return full;
  }

  public static void RequireClosed(string root, InstallConfig config) {
    foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(config.MainExe))) {
      using (process) {
        if (process.Id == Process.GetCurrentProcess().Id) continue;
        string executable;
        try { executable = process.MainModule.FileName; }
        catch { throw new IOException("无法确认应用是否已退出，请先保存文稿并关闭 " + config.Title + "。"); }
        if (executable.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase))
          throw new IOException("请先保存文稿并关闭 " + config.Title + "，然后重试。");
      }
    }
  }
}
