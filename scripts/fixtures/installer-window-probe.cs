using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// Inspect the real packaged process. Do not change desktop DPI settings or
// invoke the Install button; closing this untouched window cancels setup.
public static class InstallerWindowProbe {
  delegate bool EnumWindow(IntPtr handle, IntPtr state);
  [StructLayout(LayoutKind.Sequential)]
  struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindow callback, IntPtr state);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumWindow callback, IntPtr state);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle, out uint processId);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr handle, StringBuilder text, int capacity);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr handle, StringBuilder text, int capacity);
  [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr handle);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr handle, out Rect rect);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr handle, out Rect rect);
  [DllImport("user32.dll")] static extern int MapWindowPoints(IntPtr source, IntPtr target, ref Rect rect, uint count);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr handle);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr handle, uint message, IntPtr wParam, IntPtr lParam);

  public static int Main(string[] args) {
    var info = new ProcessStartInfo(Path.GetFullPath(args[0])) {
      UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden,
      WorkingDirectory = Path.GetTempPath()
    };
    using (var process = Process.Start(info)) {
      IntPtr window = IntPtr.Zero;
      try {
        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (window == IntPtr.Zero && DateTime.UtcNow < deadline && !process.HasExited) {
          EnumWindows(delegate(IntPtr handle, IntPtr state) {
            uint id; GetWindowThreadProcessId(handle, out id);
            var title = new StringBuilder(200); GetWindowText(handle, title, title.Capacity);
            if (id == process.Id && title.ToString() == "Qings Setup") window = handle;
            return true;
          }, IntPtr.Zero);
          Thread.Sleep(50);
        }
        if (window == IntPtr.Zero) throw new Exception("Packaged installer did not create its setup window.");
        process.WaitForInputIdle(5000);
        Rect client; GetClientRect(window, out client);
        var panels = new List<Rect>();
        EnumChildWindows(window, delegate(IntPtr handle, IntPtr state) {
          var type = new StringBuilder(200); GetClassName(handle, type, type.Capacity);
          if (GetParent(handle) == window && type.ToString().StartsWith("WindowsForms10.Window")) {
            Rect bounds; GetWindowRect(handle, out bounds); MapWindowPoints(IntPtr.Zero, window, ref bounds, 2);
            panels.Add(bounds);
          }
          return true;
        }, IntPtr.Zero);
        var footer = panels.Find(panel => Math.Abs(panel.Left) <= 2 && Math.Abs(panel.Right - client.Right) <= 2
          && Math.Abs(panel.Bottom - client.Bottom) <= 2);
        if (footer.Right == 0) throw new Exception("Packaged window has empty space beside or below its content.");
        Console.WriteLine("Packaged process DPI: " + GetDpiForWindow(window) + "; client: " + client.Right + "x" + client.Bottom
          + "; footer: " + footer.Right + "x" + (footer.Bottom - footer.Top));
        File.WriteAllText(args[1], "{\"dpi\":" + GetDpiForWindow(window) + ",\"clientWidth\":" + client.Right
          + ",\"clientHeight\":" + client.Bottom + ",\"footerRight\":" + footer.Right + ",\"footerBottom\":" + footer.Bottom + "}");
        return 0;
      } catch (Exception error) { Console.Error.WriteLine(error.Message); return 1; }
      finally {
        if (window != IntPtr.Zero) PostMessage(window, 0x0010, IntPtr.Zero, IntPtr.Zero);
        if (!process.WaitForExit(5000)) process.Kill();
      }
    }
  }
}
