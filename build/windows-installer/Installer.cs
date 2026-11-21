using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

public static class InstallerEntry {
  [STAThread]
  public static int Main(string[] args) {
    Application.EnableVisualStyles();
    Application.SetCompatibleTextRenderingDefault(false);
    bool silent = Array.IndexOf(args, "--silent") >= 0;
    try {
      var config = InstallConfig.Load();
      using (var mutex = new Mutex(false, @"Local\Qings.Install." + config.Id)) {
        if (!mutex.WaitOne(0)) throw new IOException("另一个安装程序正在运行，请稍候。");
        try {
          var existing = InstallPaths.Existing(config);
          string requested = null;
          for (int i = 0; i < args.Length; i++) {
            if (args[i] == "--silent") continue;
            if (args[i] == "--installto" && i + 1 < args.Length) requested = args[++i];
            else throw new IOException("安装参数无效。");
          }
          var target = requested ?? existing ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), config.Id);
          if (silent) { Install(target, existing, config); return 0; }
          using (var form = new InstallForm(config, existing, target)) {
            Application.Run(form);
            return form.Installed ? 0 : 2;
          }
        } finally { mutex.ReleaseMutex(); }
      }
    } catch (Exception error) {
      if (!silent) MessageBox.Show(error.Message, "安装未完成", MessageBoxButtons.OK, MessageBoxIcon.Error);
      return 1;
    }
  }

  public static void Install(string target, string existing, InstallConfig config, Action<string> report = null) {
    target = InstallPaths.Validate(target, existing, config);
    InstallPaths.RequireClosed(target, config);
    var temp = Path.Combine(Path.GetTempPath(), "Qings-setup-" + Guid.NewGuid().ToString("N"));
    var security = new DirectorySecurity();
    security.SetAccessRuleProtection(true, false);
    security.AddAccessRule(new FileSystemAccessRule(WindowsIdentity.GetCurrent().User, FileSystemRights.FullControl,
      InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
    Directory.CreateDirectory(temp, security);
    try {
      if (report != null) report("正在准备安装文件…");
      var setup = Path.Combine(temp, "Setup.exe");
      using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream("setup.exe"))
      using (var output = new FileStream(setup, FileMode.CreateNew, FileAccess.Write, FileShare.None)) input.CopyTo(output);
      if (report != null) report("正在校验安装包…");
      using (var sha = SHA256.Create())
      using (var input = File.OpenRead(setup)) {
        var hash = BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "");
        if (!String.Equals(hash, config.PayloadHash, StringComparison.OrdinalIgnoreCase)) throw new IOException("安装包校验失败，请重新获取安装包。");
      }
      // Recheck after extraction: do not overwrite files created while the UI was open.
      InstallPaths.Validate(target, InstallPaths.Existing(config), config);
      InstallPaths.RequireClosed(target, config);
      if (report != null) report(existing == null ? "正在安装 Qings，请稍候…" : "正在更新 Qings，请稍候…");
      using (var child = Process.Start(new ProcessStartInfo(setup, "--silent --installto \"" + target + "\"") {
        UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = temp
      })) {
        child.WaitForExit();
        if (child.ExitCode != 0) throw new IOException("安装未完成，请检查文件夹权限和磁盘空间后重试。（" + child.ExitCode + "）");
      }
      if (InstallPaths.InstalledVersion(target, config) != config.Version) throw new IOException("安装未完成，请检查磁盘空间和文件夹权限。");
    } finally {
      try { Directory.Delete(temp, true); } catch { /* Only this private extraction directory. */ }
    }
  }
}

public sealed class InstallForm : Form {
  readonly InstallConfig config;
  readonly string existing;
  readonly TextBox location = new TextBox { Name = "InstallLocation", BorderStyle = BorderStyle.None };
  readonly Button browse = new InstallerButton { Name = "Browse", Text = "浏览文件夹" };
  readonly Button install = new InstallerButton { Name = "Install", Text = "开始安装", Primary = true };
  readonly Button cancel = new InstallerButton { Name = "Cancel", Text = "取消", DialogResult = DialogResult.Cancel };
  readonly Label status = new Label { Name = "Status", AutoSize = false };
  readonly CheckBox launch = new CheckBox { Text = "启动 Qings", Checked = true, AutoSize = true };
  readonly ProgressBar progress = new ProgressBar { Name = "Progress", Style = ProgressBarStyle.Marquee, MarqueeAnimationSpeed = 30, Visible = false };
  bool busy;
  public bool Installed { get; private set; }

  static Label TextLabel(string text, float size, bool bold, Color color, int x, int y, int width, int height) {
    return new Label { Text = text, Font = new Font("Microsoft YaHei UI", size, bold ? FontStyle.Bold : FontStyle.Regular),
      ForeColor = color, BackColor = Color.Transparent, AutoSize = false, Location = new Point(x, y), Size = new Size(width, height) };
  }

  public InstallForm(InstallConfig config, string existing, string target) {
    // DPI scaling must see the complete control tree. Otherwise setting the
    // scale mode can resize the empty form before the fixed-size children exist.
    SuspendLayout();
    this.config = config; this.existing = existing;
    Text = "Qings Setup";
    ClientSize = new Size(680, 476);
    Font = new Font("Microsoft YaHei UI", 10);
    BackColor = InstallerTheme.Background; ForeColor = InstallerTheme.Ink;
    DoubleBuffered = true;
    FormBorderStyle = FormBorderStyle.FixedDialog;
    MaximizeBox = false; MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen;
    var brand = new PictureBox { Location = new Point(32, 30), Size = new Size(52, 52), SizeMode = PictureBoxSizeMode.Zoom };
    using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream("brand.png")) {
      if (input != null) using (var image = Image.FromStream(input)) brand.Image = new Bitmap(image);
    }
    var title = TextLabel(config.Title, 24, true, InstallerTheme.Ink, 100, 24, 340, 48);
    var subtitle = TextLabel("为灵感留一处空间", 10, false, InstallerTheme.Muted, 103, 76, 330, 24);
    var version = TextLabel("v" + config.Version, 10, false, InstallerTheme.Muted, 532, 45, 116, 26);
    version.TextAlign = ContentAlignment.MiddleRight;
    var card = new InstallerCard { Location = new Point(28, 126), Size = new Size(624, 180) };
    var heading = TextLabel(existing == null ? "选择安装位置" : "更新现有安装", 12, true, InstallerTheme.Ink, 22, 19, 570, 28);
    var hint = TextLabel(existing == null ? "选择一个专用文件夹，即可开始创作。" : "已找到 Qings，将在原位置完成更新或修复。", 9.5f, false, InstallerTheme.Muted, 22, 56, 570, 25);
    var inputBorder = new InstallerCard { Location = new Point(22, 97), Size = new Size(444, 46) };
    location.Text = target; location.SetBounds(14, 12, 414, 23); location.ReadOnly = existing != null;
    location.BackColor = Color.White; location.ForeColor = InstallerTheme.Ink; location.AccessibleName = "安装位置";
    inputBorder.Controls.Add(location);
    browse.SetBounds(478, 97, 124, 46); browse.Enabled = existing == null;
    browse.Click += delegate {
      using (var picker = new FolderBrowserDialog { Description = "选择专用于 Qings 的空文件夹", SelectedPath = location.Text, ShowNewFolderButton = true }) {
        if (picker.ShowDialog(this) == DialogResult.OK) location.Text = picker.SelectedPath;
      }
    };
    card.Controls.AddRange(new Control[] { heading, hint, inputBorder, browse });
    status.SetBounds(36, 324, 608, 48); status.ForeColor = InstallerTheme.Muted;
    status.Text = existing == null ? "文稿和个人设置独立保存，不受程序更新影响。" : "更新前，请先保存文稿并退出 Qings。";
    progress.SetBounds(36, 378, 608, 5);
    var footer = new Panel { Location = new Point(0, 404), Size = new Size(680, 72), BackColor = Color.FromArgb(238, 241, 247) };
    var note = TextLabel("QINGS  /  创作从这里开始", 9, false, InstallerTheme.Muted, 36, 27, 300, 24);
    launch.Location = new Point(36, 26); launch.Visible = false;
    install.SetBounds(506, 16, 138, 42); cancel.SetBounds(390, 16, 100, 42);
    if (existing != null) install.Text = "更新 / 修复";
    footer.Controls.AddRange(new Control[] { note, launch, install, cancel });
    install.Click += async delegate {
      if (Installed) {
        if (launch.Checked) {
          try { Process.Start(new ProcessStartInfo(Path.Combine(location.Text, config.Title + ".exe")) { UseShellExecute = false, WorkingDirectory = location.Text }); }
          catch (Exception error) { MessageBox.Show(error.Message, "无法启动应用"); }
        }
        Close(); return;
      }
      busy = true; install.Enabled = browse.Enabled = cancel.Enabled = location.Enabled = false;
      progress.Visible = true;
      status.ForeColor = InstallerTheme.Muted; status.Text = "正在准备安装，请稍候…";
      var selected = location.Text;
      IProgress<string> updates = new Progress<string>(message => status.Text = message);
      try {
        await Task.Run(() => InstallerEntry.Install(selected, existing, config, message => updates.Report(message)));
        Installed = true; location.Text = InstallPaths.Normalize(location.Text);
        status.ForeColor = Color.FromArgb(32, 119, 83);
        status.Text = "已准备就绪，开始你的下一段创作。";
        install.Text = "完成"; install.Enabled = true; launch.Visible = true; note.Visible = false;
        cancel.Visible = false;
      } catch (Exception error) {
        status.ForeColor = Color.FromArgb(180, 52, 59); status.Text = error.Message;
        install.Enabled = cancel.Enabled = location.Enabled = true; browse.Enabled = existing == null;
      } finally { busy = false; progress.Visible = false; }
    };
    FormClosing += delegate(object sender, FormClosingEventArgs e) { if (busy) e.Cancel = true; };
    FormClosed += delegate { if (brand.Image != null) brand.Image.Dispose(); };
    Controls.AddRange(new Control[] { brand, title, subtitle, version, card, status, progress, footer });
    AcceptButton = install; CancelButton = cancel;
    Shown += delegate { ActiveControl = install; location.Select(0, 0); };
    AutoScaleDimensions = new SizeF(96, 96); AutoScaleMode = AutoScaleMode.Dpi;
    ResumeLayout(false);
    PerformLayout();
  }
}
