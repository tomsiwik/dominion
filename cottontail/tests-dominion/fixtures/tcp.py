# A TCP server on 127.0.0.1 for the tests of tests-dominion. It prints its port. Each connection first sends one line
# that says what the server does with it:
#   reset   it answers "hi" and resets the connection at once
#   end     it answers "hi" and closes its side
#   echo    it sends back what it gets
import os, socket, struct, sys, threading

def serve(conn):
    try:
        line = b""
        while not line.endswith(b"\n"):
            more = conn.recv(1)
            if not more: return
            line += more
        mode = line.strip()
        if mode == b"reset":
            conn.sendall(b"hi")
            conn.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
        elif mode == b"end":
            conn.sendall(b"hi")
        else:
            while True:
                data = conn.recv(65536)
                if not data: return
                conn.sendall(data)
    except OSError:
        pass
    finally:
        conn.close()

# A test that is killed leaves its server behind: it ends by itself.
threading.Timer(60, lambda: os._exit(0)).start()
server = socket.socket()
server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
server.bind(("127.0.0.1", 0))
server.listen(16)
print(server.getsockname()[1], flush=True)
while True:
    conn, _ = server.accept()
    threading.Thread(target=serve, args=(conn,), daemon=True).start()
