import socket, select, threading

def tunnel(c, s):
    while True:
        r, _, _ = select.select([c, s], [], [], 60)
        if not r: break
        for sock in r:
            data = sock.recv(65536)
            if not data: return
            (s if sock is c else c).sendall(data)

def handle(client):
    try:
        req = client.recv(4096).decode("latin1")
        first = req.splitlines()[0]
        method, target, _ = first.split()
        if method == "CONNECT":
            host, port = target.split(":")
            remote = socket.create_connection((host, int(port)), timeout=15)
            client.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
            tunnel(client, remote)
    except Exception:
        pass
    finally:
        client.close()

srv = socket.socket()
srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
srv.bind(("127.0.0.1", 9999))
srv.listen(128)
print("HTTP CONNECT proxy listening on 127.0.0.1:9999")
while True:
    c, _ = srv.accept()
    threading.Thread(target=handle, args=(c,), daemon=True).start()