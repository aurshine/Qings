using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Win32;

public static class InstallerPathsProbe {
  [DllImport("user32.dll")]
  static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  static void Check(bool condition, string message) {
    if (!condition) { Console.Error.WriteLine(message); throw new Exception(message); }
  }
  static void Reject(Action action) {
    try { action(); } catch (IOException) { return; }
    throw new Exception("Unsafe path was accepted");
  }
  static void Capture(Form form, string file) {
    form.ShowInTaskbar = false; form.StartPosition = FormStartPosition.Manual;
    form.Location = new Point(-32000, -32000);
    form.Show(); Application.DoEvents();
    var footer = form.Controls.OfType<Panel>().Last();
    using (var graphics = form.CreateGraphics()) {
      Console.WriteLine("Native DPI: " + graphics.DpiX + "; client: " + form.ClientSize + "; footer: " + footer.Bounds);
    }
    Check(Math.Abs(footer.Right - form.ClientSize.Width) <= 2 && Math.Abs(footer.Bottom - form.ClientSize.Height) <= 2,
      "Window scaled without its content: footer must fill width and stay at the bottom");
    foreach (Control child in form.Controls) {
      Check(child.Left >= 0 && child.Top >= 0 && child.Right <= form.ClientSize.Width && child.Bottom <= form.ClientSize.Height,
        "Top-level content outside window: " + child.GetType().Name + " " + child.Bounds);
    }
    foreach (var name in new[] { "InstallLocation", "Browse", "Install", "Cancel" }) {
      var control = form.Controls.Find(name, true)[0];
      Check(control.Right <= control.Parent.ClientSize.Width && control.Bottom <= control.Parent.ClientSize.Height,
        "Clipped control: " + name);
    }
    using (var bitmap = new Bitmap(form.Width, form.Height)) {
      form.DrawToBitmap(bitmap, new Rectangle(Point.Empty, bitmap.Size)); bitmap.Save(file);
    }
  }
  [STAThread]
  public static void Main(string[] args) {
    // Change only this test thread's awareness, never the user's display
    // settings. The default run uses the release's real DPI-aware manifest.
    if (args.Contains("--unaware")) Check(SetThreadDpiAwarenessContext(new IntPtr(-1)) != IntPtr.Zero, "Cannot create a 96-DPI test context");
    Application.EnableVisualStyles();
    if (args[0] == "--artifact") {
      var assembly = Assembly.LoadFile(Path.GetFullPath(args[1]));
      var settings = assembly.GetType("InstallConfig").GetMethod("Load").Invoke(null, null);
      foreach (var mode in new[] { "install", "upgrade" }) {
        using (var form = (Form)Activator.CreateInstance(assembly.GetType("InstallForm"),
            new object[] { settings, mode == "upgrade" ? @"D:\Apps\Qings" : null, @"D:\Apps\Qings" })) {
          Capture(form, Path.Combine(args[2], "artifact-" + mode + ".png"));
        }
      }
      Console.WriteLine("Verified the generated installer assembly at native process DPI.");
      return;
    }
    var root = Path.GetFullPath(args[0]);
    var config = new InstallConfig { Id = args[1], Title = "Qings", MainExe = "Qings.exe", Version = "1.0.1" };
    var target = Path.Combine(root, "中文目录 with spaces", "Qings");
    Check(InstallPaths.Existing(config) == null, "Unexpected existing install");
    Check(InstallPaths.Validate(target, null, config) == target, "Custom path not accepted");
    Reject(() => InstallPaths.Validate(Path.GetPathRoot(root), null, config));
    Reject(() => InstallPaths.Validate("relative", null, config));
    Reject(() => InstallPaths.Validate(@"C:relative", null, config));
    Reject(() => InstallPaths.Validate(@"\\server\share\Qings", null, config));
    Directory.CreateDirectory(target);
    File.WriteAllText(Path.Combine(target, "文稿.md"), "keep");
    Reject(() => InstallPaths.Validate(target, null, config));
    Check(File.ReadAllText(Path.Combine(target, "文稿.md")) == "keep", "Validation modified user files");
    File.Delete(Path.Combine(target, "文稿.md"));
    Directory.CreateDirectory(Path.Combine(target, "current"));
    File.WriteAllText(Path.Combine(target, "Update.exe"), "fixture");
    var manifest = Path.Combine(target, "current", "sq.version");
    File.WriteAllText(manifest, "<package><metadata><id>other.app</id><version>1.0.0</version></metadata></package>");
    Reject(() => InstallPaths.Validate(target, null, config));
    File.WriteAllText(manifest, "<package><metadata><id>" + config.Id + "</id><version>1.0.0</version></metadata></package>");
    var keyPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + config.Id;
    using (var hive = RegistryKey.OpenBaseKey(RegistryHive.CurrentUser, RegistryView.Registry64)) {
      try {
        using (var key = hive.CreateSubKey(keyPath)) key.SetValue("InstallLocation", target);
        Check(InstallPaths.Same(InstallPaths.Existing(config), target), "Existing custom path not restored");
        Reject(() => InstallPaths.Validate(Path.Combine(root, "second copy"), target, config));
        Check(InstallPaths.Validate(target, target, config) == target, "Upgrade rejected original path");
        using (var form = new InstallForm(config, target, target)) {
          Check(!form.Controls.Find("Browse", true)[0].Enabled, "Upgrade allowed another folder");
          Check(((TextBox)form.Controls.Find("InstallLocation", true)[0]).ReadOnly, "Upgrade path was editable");
          Capture(form, Path.Combine(root, "installer-upgrade.png"));
        }
      } finally { hive.DeleteSubKeyTree(keyPath, false); }
    }
    config.Version = "0.9.0";
    Reject(() => InstallPaths.Validate(target, null, config));
    config.Version = "1.0.1";
    using (var form = new InstallForm(config, null, Path.Combine(root, "新安装", "Qings"))) {
      Check(form.Controls.Find("Browse", true)[0].Enabled, "First install has no folder picker");
      Check(!((TextBox)form.Controls.Find("InstallLocation", true)[0]).ReadOnly, "First install path not editable");
      Capture(form, Path.Combine(root, "installer-first-install.png"));
      form.Scale(new SizeF(1.5f, 1.5f));
      Capture(form, Path.Combine(root, "installer-scaled.png"));
      form.Controls.Find("Cancel", true)[0].Focus();
      ((Button)form.Controls.Find("Cancel", true)[0]).PerformClick();
      Check(!form.Installed, "Cancellation installed the app");
      Check(!Directory.Exists(Path.Combine(root, "新安装")), "Cancellation created installation directory");
    }
    Console.WriteLine("Verified first-install picker, original path recovery, migration/unsafe-directory rejection, downgrade and cancellation.");
  }
}
