import http.server
import json
import os
import urllib.parse

# exp serves the three JWT values the local identity service reads at startup.
JWT_VALUES = {
    "Auth:JWT:Issuer": "EXP_FIXTURE_JWT_ISSUER",
    "Auth:JWT:Audience": "EXP_FIXTURE_JWT_AUDIENCE",
    "Auth:JWT:Secret": "EXP_FIXTURE_JWT_SECRET",
}


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path == "/api/v1/config":
            name = urllib.parse.parse_qs(url.query).get("name", [""])[0]
            variable = JWT_VALUES.get(name)
            if variable is None or variable not in os.environ:
                self.send_response(404)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"name": name, "value": os.environ[variable]}).encode())
            return

        gate = os.environ.get("HEALTH_GATE_FILE")
        self.send_response(200 if not gate or os.path.isfile(gate) else 503)
        self.end_headers()
        self.wfile.write(b"healthy")

    def log_message(self, *_):
        pass


http.server.ThreadingHTTPServer(("127.0.0.1", int(os.environ["PORT"])), Handler).serve_forever()
