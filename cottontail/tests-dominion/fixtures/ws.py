# A WebSocket server on 127.0.0.1 for the tests of tests-dominion. It prints its port. After the handshake the path says
# what it sends:
#   /clean      a close frame with the code 1000 and the reason "bye"
#   /one-byte   a close frame whose payload is one byte, which no close frame may have
#   /code-1005  a close frame with a code that must not be sent
#   /bad        the text "a" and a frame with a reserved bit, in one piece
#   /end        nothing: it closes the connection without a close frame
#   /echo       nothing: it answers the client's close frame with the same
# Then it reads until the client closes. For /echo it prints the payload of the client's close frame as hex.
import base64, hashlib, os, socket, sys, threading

def frame(opcode, payload, first=0x80):
    return bytes([first | opcode, len(payload)]) + payload

def read_frame(conn):
    head = b""
    while len(head) < 6:
        more = conn.recv(6 - len(head))
        if not more: return None
        head += more
    n = head[1] & 0x7f
    data = b""
    while len(data) < n:
        more = conn.recv(n - len(data))
        if not more: return None
        data += more
    return head[0] & 0x0f, bytes(b ^ head[2 + i % 4] for i, b in enumerate(data))

def serve(conn):
    try:
        data = b""
        while b"\r\n\r\n" not in data:
            more = conn.recv(65536)
            if not more: return
            data += more
        lines = data.decode().split("\r\n")
        path = lines[0].split(" ")[1]
        key = [l.split(":", 1)[1].strip() for l in lines if l.lower().startswith("sec-websocket-key:")][0]
        accept = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        conn.sendall(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n").encode())
        if path == "/clean": conn.sendall(frame(8, b"\x03\xe8bye"))
        elif path == "/one-byte": conn.sendall(frame(8, b"\x03"))
        elif path == "/code-1005": conn.sendall(frame(8, b"\x03\xed"))
        elif path == "/bad": conn.sendall(frame(1, b"a") + frame(1, b"b", 0xc0))
        elif path == "/end": return
        while True:
            got = read_frame(conn)
            if got is None: return
            if got[0] == 8 and path == "/echo":
                print(got[1].hex(), flush=True)
                conn.sendall(frame(8, got[1]))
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
