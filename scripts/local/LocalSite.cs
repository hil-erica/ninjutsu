// Windows .NET Framework console application. Only the embedded build is served.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;

class LocalSite
{
    static int Port = 4173;
    static string Host { get { return "127.0.0.1:" + Port; } }
    static string Page { get { return "http://" + Host + "/kagebunshin.html"; } }
    static string StopName { get { return @"Local\Ninjutsu-Local-" + Port + "-Stop"; } }
    static readonly Dictionary<string, byte[]> Tickets = new Dictionary<string, byte[]>();
    static DateTime Deadline;
    static readonly Dictionary<string, byte[]> Site = new Dictionary<string, byte[]>(StringComparer.Ordinal);
    static readonly Dictionary<string, string> Types = new Dictionary<string, string> {
        {".html", "text/html; charset=utf-8"}, {".js", "text/javascript; charset=utf-8"},
        {".css", "text/css; charset=utf-8"}, {".json", "application/json"}, {".mp3", "audio/mpeg"},
        {".mp4", "video/mp4"}, {".png", "image/png"}, {".svg", "image/svg+xml"},
        {".ico", "image/x-icon"}, {".gif", "image/gif"}
    };

    static void Load()
    {
        using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("site.zip"))
        using (var archive = new ZipArchive(resource))
        {
            foreach (var file in archive.Entries)
            using (var input = file.Open())
            using (var output = new MemoryStream())
            {
                input.CopyTo(output);
                Site.Add("/" + file.FullName, output.ToArray());
            }
        }
        if (!Site.ContainsKey("/kagebunshin.html")) throw new InvalidDataException();
    }

    static string RobotOptions()
    {
        var pairs = new List<string>();
        foreach (var key in new[] { "myuserid", "myroomid", "remoteuserid", "appid", "apikey",
            "capturesize", "websocketurl", "autowebsockconnect", "streaming2local", "streamingwebsocketurl" })
        {
            var name = key == "myuserid" ? "MYID" : key == "remoteuserid" ? "REMOTEID" : key.ToUpperInvariant();
            var value = Environment.GetEnvironmentVariable(name);
            if (!String.IsNullOrEmpty(value)) pairs.Add(key + "=" + Uri.EscapeDataString(value));
        }
        Environment.SetEnvironmentVariable("APPID", null);
        Environment.SetEnvironmentVariable("APIKEY", null);
        return "#robot?" + String.Join("&", pairs);
    }

    static string Option(string key, string fallback)
    {
        var value = Environment.GetEnvironmentVariable(key);
        return String.IsNullOrWhiteSpace(value) ? fallback : value.Trim();
    }

    // Only per-window tickets are passed to Chrome. Clear the inherited keys before
    // starting either process. Tickets are single-use and scoped to this server.
    internal static string[] SkyWayUrls()
    {
        string room = Option("MYROOMID", "debug-" + Guid.NewGuid().ToString("N").Substring(0, 12));
        string op = Option("OPERATORID", "operator"), robot = Option("ROBOTID", "robot");
        if (op == robot || op == "*" || robot == "*" || op.Contains(";") || robot.Contains(";")) {
            throw new ArgumentException("Invalid IDs");
        }
        var values = "appid=" + Uri.EscapeDataString(Option("APPID", "")) +
            "&apikey=" + Uri.EscapeDataString(Option("APIKEY", ""));
        Environment.SetEnvironmentVariable("APPID", null);
        Environment.SetEnvironmentVariable("APIKEY", null);
        var urls = new string[2];
        Deadline = DateTime.UtcNow.AddMinutes(2);
        for (int i = 0; i < 2; i++) {
            string ticket = Guid.NewGuid().ToString("N");
            Tickets.Add(ticket, Encoding.UTF8.GetBytes(values));
            urls[i] = Page + "#skyway-" + (i == 0 ? "operator" : "robot") +
                "?launchid=" + ticket + "&myroomid=" + Uri.EscapeDataString(room) +
                "&myuserid=" + Uri.EscapeDataString(i == 0 ? op : robot) +
                "&remoteuserid=" + Uri.EscapeDataString(i == 0 ? robot : op) +
                "&capturesize=" + Uri.EscapeDataString(Option("CAPTURESIZE", "720")) +
                (i == 0 ? "&teleopemode=true" :
                    "&websocketurl=" + Uri.EscapeDataString(Option("WEBSOCKETURL", "wss://127.0.0.1:8000")) +
                    "&autowebsockconnect=" + Uri.EscapeDataString(Option("AUTOWEBSOCKCONNECT", "false")));
        }
        return urls;
    }

    static byte[] Redeem(string ticket)
    {
        byte[] data;
        lock (Tickets) {
            if (ticket == null || DateTime.UtcNow >= Deadline || !Tickets.TryGetValue(ticket, out data)) return null;
            Tickets.Remove(ticket);
            return data;
        }
    }

    static void OpenChrome(string mode)
    {
        foreach (string dir in new[] { "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA" })
        {
            var root = Environment.GetEnvironmentVariable(dir);
            if (String.IsNullOrEmpty(root)) continue;
            var chrome = Path.Combine(root, @"Google\Chrome\Application\chrome.exe");
            if (!File.Exists(chrome)) continue;
            if (mode == "--pair" || mode == "--skyway-debug") {
                var live = mode == "--skyway-debug" ? SkyWayUrls() : null;
                string room = "debug-" + Guid.NewGuid().ToString("N").Substring(0, 6);
                var area = System.Windows.Forms.Screen.PrimaryScreen.WorkingArea;
                int width = area.Width / 2;
                foreach (string role in new[] { "operator", "robot" }) {
                    int left = area.Left + (role == "operator" ? 0 : width);
                    string url = live == null ? Page + "?pair=" + role + "&myroomid=" + room :
                        live[role == "operator" ? 0 : 1];
                    if (live == null) Console.WriteLine(role + ": " + url);
                    var args = "--new-window --window-size=" + width + "," + area.Height +
                        " --window-position=" + left + "," + area.Top + " " + url;
                    Process.Start(new ProcessStartInfo(chrome, args) { UseShellExecute = false });
                    if (role == "operator") Thread.Sleep(400);
                }
                return;
            }
            string mock = "?mode=local&myuserid=operator&myroomid=demo&remoteuserid=robot&teleopemode=true";
            string options = mode == "--devices" ? "?mode=local&myuserid=operator&myroomid=preview" :
                mode == "--robot" ? RobotOptions() : mock;
            var launch = new ProcessStartInfo(chrome, Page + options);
            launch.UseShellExecute = false;
            Process.Start(launch);
            return;
        }
        Console.WriteLine("Open the displayed URL in Chrome. Select local mode for an offline trial.");
    }

    static void Serve(object state)
    {
        using (var client = (TcpClient)state)
        try {
            client.ReceiveTimeout = 4000;
            client.SendTimeout = 8000;
            using (var stream = client.GetStream())
            {
                var buffer = new byte[16384];
                int n = 0;
                while (n < buffer.Length) {
                    var count = stream.Read(buffer, n, buffer.Length - n);
                    if (count == 0) return;
                    n += count;
                    if (Encoding.ASCII.GetString(buffer, 0, n).Contains("\r\n\r\n")) break;
                }
                string headers = Encoding.ASCII.GetString(buffer, 0, n);
                int end = headers.IndexOf("\r\n\r\n", StringComparison.Ordinal);
                if (end < 0) return;
                var lines = headers.Substring(0, end).Split(new[] { "\r\n" }, StringSplitOptions.None);
                var request = lines[0].Split(' ');
                bool correctHost = false;
                string origin = null, ticket = null;
                for (int i = 1; i < lines.Length; ++i) {
                    if (lines[i].StartsWith("Origin:", StringComparison.OrdinalIgnoreCase)) origin = lines[i].Substring(7).Trim();
                    const string header = "X-Ninjutsu-Launch:";
                    if (lines[i].StartsWith(header, StringComparison.OrdinalIgnoreCase)) ticket = lines[i].Substring(header.Length).Trim();
                    if (!lines[i].StartsWith("Host:", StringComparison.OrdinalIgnoreCase)) continue;
                    if (correctHost || lines[i].Substring(5).Trim() != Host) return;
                    correctHost = true;
                }
                byte[] body = null;
                string type = "text/plain";
                if (correctHost && request.Length == 3 && request[0] == "POST" &&
                    request[1] == "/launch" && origin == "http://" + Host) {
                    body = Redeem(ticket);
                }
                if (correctHost && request.Length == 3 && (request[0] == "GET" || request[0] == "HEAD")) {
                    string path = Uri.UnescapeDataString(request[1].Split('?')[0]);
                    if (path == "/") path = "/index.html";
                    if (Site.TryGetValue(path, out body)) type = Types[Path.GetExtension(path)];
                }
                string status = body != null ? "200 OK" : "404 Not Found";
                var head = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: " + type +
                    "\r\nContent-Length: " + (body == null ? 0 : body.Length) +
                    "\r\nConnection: close\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer" +
                    "\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: SAMEORIGIN\r\n\r\n");
                stream.Write(head, 0, head.Length);
                if (body != null && request[0] != "HEAD") stream.Write(body, 0, body.Length);
            }
        } catch (IOException) { } catch (SocketException) { } catch (UriFormatException) { }
    }

    static int Main(string[] args)
    {
        var mode = args.Length > 0 ? args[0] : "--local";
        if (mode == "--skyway-debug" || mode == "--stop-skyway") Port = 4174;
        if (mode == "--devices" || mode == "--stop-devices") Port = 4175;
        if (mode == "--stop" || mode == "--stop-skyway" || mode == "--stop-devices") {
            EventWaitHandle stop;
            if (EventWaitHandle.TryOpenExisting(StopName, out stop)) {
                using (stop) stop.Set();
            }
            return 0;
        }
        if (mode != "--local" && mode != "--robot" && mode != "--serve" && mode != "--pair" &&
            mode != "--skyway-debug" && mode != "--devices") return 1;
        var server = new TcpListener(IPAddress.Loopback, Port);
        server.ExclusiveAddressUse = true;
        try {
            Load();
            server.Start();
            using (var stop = new EventWaitHandle(false, EventResetMode.ManualReset, StopName)) {
                Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e) { e.Cancel = true; stop.Set(); };
                Console.WriteLine(Page);
                Console.WriteLine(mode == "--skyway-debug"
                    ? "SkyWay test. Leave both rooms before using Ctrl+C or stop-skyway-debug.bat."
                    : mode == "--devices"
                    ? "Local device preview. Leave and close the tab before using Ctrl+C or stop-device-preview.bat."
                    : "Local only. Close the browser session first, then use Ctrl+C or stop-local.bat.");
                if (mode != "--serve") OpenChrome(mode);
                while (!stop.WaitOne(0)) {
                    if (Deadline != default(DateTime) && DateTime.UtcNow >= Deadline) {
                        lock (Tickets) Tickets.Clear();
                        Deadline = default(DateTime);
                    }
                    if (server.Pending()) ThreadPool.QueueUserWorkItem(Serve, server.AcceptTcpClient());
                    else stop.WaitOne(15);
                }
            }
            return 0;
        } catch (SocketException) {
            Console.Error.WriteLine("Cannot listen on " + Host + ". Close any previous local server first.");
            return 2;
        } catch (Exception e) {
            Console.Error.WriteLine("Local startup failed (" + e.GetType().Name + ").");
            return 1;
        } finally { server.Stop(); }
    }
}
