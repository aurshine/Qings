using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

public static class UninstallEntry {
  [STAThread]
  public static int Main(string[] args) {
    Application.EnableVisualStyles();
    try {
      if (args.Length > 1 || (args.Length == 1 && args[0] != "--silent")) throw new IOException("卸载参数无效。");
      var config = InstallConfig.Load();
      var root = InstallPaths.Normalize(AppDomain.CurrentDomain.BaseDirectory);
      if (InstallPaths.InstalledVersion(root, config) == null) throw new IOException("无法识别安装位置，请从 Windows 已安装的应用中卸载。");
      InstallPaths.RequireClosed(root, config);
      if (args.Length == 0 && MessageBox.Show("确认卸载 " + config.Title + "？\n独立项目目录、文稿和用户设置会保留。",
          "卸载 " + config.Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return 2;
      Process.Start(new ProcessStartInfo(Path.Combine(root, "Update.exe"), "uninstall" + (args.Length == 1 ? " --silent" : "")) {
        UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetTempPath()
      });
      return 0;
    } catch (Exception error) {
      if (args.Length == 0) MessageBox.Show(error.Message, "卸载未完成", MessageBoxButtons.OK, MessageBoxIcon.Error);
      return 1;
    }
  }
}
