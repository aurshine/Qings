using System;
class UpdateProbe {
  static void Main(string[] args) {
    if (args.Length > 0 && args[0].StartsWith("--veloapp-")) return;
    Console.WriteLine("Qings update verification probe");
    if (args.Length > 0 && args[0] == "--hold") System.Threading.Thread.Sleep(30000);
  }
}
