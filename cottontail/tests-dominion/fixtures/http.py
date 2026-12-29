# A small HTTP server on 127.0.0.1 for the tests of tests-dominion. It prints its port, then serves by path:
#   /parts   a body packed with deflate, in two pieces with a pause between them; /parts?raw leaves the zlib header out
#   /keep                  a response on a connection that stays open; the body is the number of connections to its port so far
#   /leave                 a response that promises to keep the connection, which the server then closes
#   /reset                 the head and half of the body, then the connection is reset
import os, socket, struct, sys, threading, time, zlib

TEXT = b"the quick brown fox jumps over the lazy dog. " * 40
connections = {}

def head(length, extra=b""):
    return b"HTTP/1.1 200 OK\r\ncontent-length: " + str(length).encode() + b"\r\n" + extra + b"\r\n"

def serve(conn, port):
    data = b""
    try:
        while True:
            while b"\r\n\r\n" not in data:
                more = conn.recv(65536)
                if not more: return
                data += more
            request, data = data.split(b"\r\n\r\n", 1)
            path = request.split(b" ")[1].decode()
            if path.startswith("/parts"):
                packed = zlib.compress(TEXT)
                if "raw" in path: packed = packed[2:-4]
                half = len(packed) // 2
                conn.sendall(head(len(packed), b"content-encoding: deflate\r\n") + packed[:half])
                time.sleep(0.15)
                conn.sendall(packed[half:])
            elif path == "/keep":
                body = str(connections[port]).encode()
                conn.sendall(head(len(body)) + body)
            elif path == "/leave":
                conn.sendall(head(2, b"connection: keep-alive\r\n") + b"ok")
                return
            elif path == "/reset":
                conn.sendall(head(len(TEXT)) + TEXT[:100])
                time.sleep(0.15)
                conn.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
                return
            else:
                conn.sendall(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n")
    except OSError:
        pass
    finally:
        conn.close()

def listen(server):
    port = server.getsockname()[1]
    while True:
        conn, _ = server.accept()
        connections[port] = connections.get(port, 0) + 1
        threading.Thread(target=serve, args=(conn, port), daemon=True).start()

# A test that is killed leaves its server behind: it ends by itself.
threading.Timer(60, lambda: os._exit(0)).start()
# As many ports as the first argument says, on one line.
servers = []
for _ in range(int(sys.argv[1]) if len(sys.argv) > 1 else 1):
    server = socket.socket()
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("127.0.0.1", 0))
    server.listen(64)
    servers.append(server)
print(" ".join(str(s.getsockname()[1]) for s in servers), flush=True)
for server in servers[1:]: threading.Thread(target=listen, args=(server,), daemon=True).start()
listen(servers[0])
