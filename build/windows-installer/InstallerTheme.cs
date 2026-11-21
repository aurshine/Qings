using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

// Keep the native window, keyboard navigation and button semantics. Only the
// presentation is drawn here; installation and update contracts live elsewhere.
public static class InstallerTheme {
  public static Color Background = Color.FromArgb(246, 247, 250);
  public static Color Ink = Color.FromArgb(31, 39, 53);
  public static Color Muted = Color.FromArgb(105, 115, 133);
  public static Color Border = Color.FromArgb(221, 226, 234);
  public static Color Accent = Color.FromArgb(59, 91, 219);
  public static GraphicsPath Round(Rectangle rectangle, int radius) {
    var path = new GraphicsPath();
    int diameter = radius * 2;
    path.AddArc(rectangle.Left, rectangle.Top, diameter, diameter, 180, 90);
    path.AddArc(rectangle.Right - diameter, rectangle.Top, diameter, diameter, 270, 90);
    path.AddArc(rectangle.Right - diameter, rectangle.Bottom - diameter, diameter, diameter, 0, 90);
    path.AddArc(rectangle.Left, rectangle.Bottom - diameter, diameter, diameter, 90, 90);
    path.CloseFigure();
    return path;
  }
}

public sealed class InstallerCard : Panel {
  public InstallerCard() { DoubleBuffered = true; BackColor = Color.White; }
  protected override void OnPaint(PaintEventArgs e) {
    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
    e.Graphics.Clear(Parent.BackColor);
    using (var shape = InstallerTheme.Round(new Rectangle(0, 0, Width - 1, Height - 1), 12))
    using (var fill = new SolidBrush(BackColor))
    using (var border = new Pen(InstallerTheme.Border)) {
      e.Graphics.FillPath(fill, shape); e.Graphics.DrawPath(border, shape);
    }
    base.OnPaint(e);
  }
}

public sealed class InstallerButton : Button {
  public bool Primary { get; set; }
  bool hover;
  public InstallerButton() {
    FlatStyle = FlatStyle.Flat;
    FlatAppearance.BorderSize = 0;
    Cursor = Cursors.Hand;
    SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
  }
  protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
  protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
  protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
  protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }
  protected override void OnPaint(PaintEventArgs e) {
    if (SystemInformation.HighContrast) { base.OnPaint(e); return; }
    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
    e.Graphics.Clear(Parent.BackColor);
    var background = Primary ? InstallerTheme.Accent : Color.White;
    if (!Enabled) background = Color.FromArgb(234, 237, 243);
    else if (hover) background = Primary ? Color.FromArgb(45, 73, 187) : Color.FromArgb(241, 244, 250);
    using (var shape = InstallerTheme.Round(new Rectangle(1, 1, Width - 3, Height - 3), 8))
    using (var fill = new SolidBrush(background))
    using (var border = new Pen(Primary ? background : InstallerTheme.Border)) {
      e.Graphics.FillPath(fill, shape); e.Graphics.DrawPath(border, shape);
    }
    var foreground = !Enabled ? InstallerTheme.Muted : Primary ? Color.White : InstallerTheme.Ink;
    TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle, foreground,
      TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
    if (Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(e.Graphics, Rectangle.Inflate(ClientRectangle, -7, -7), foreground, background);
  }
}
