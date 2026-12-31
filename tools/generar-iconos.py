#!/usr/bin/env python3
"""Genera los íconos de la app (monedero con el símbolo ₡) sin librerías externas: python3 tools/generar-iconos.py"""
import math, struct, zlib, os

def png(path, size, escala):
    S = 3  # sobremuestreo para bordes suaves
    n = size * S
    c = n / 2
    fondo = (43, 43, 43); blanco = (255, 255, 255)
    R = n * 0.5 * escala          # radio de la moneda
    grosor = R * 0.2
    filas = []
    for y in range(n):
        fila = []
        for x in range(n):
            px = fondo
            dx, dy = x - c, y - c
            d = math.hypot(dx, dy)
            if d <= R:
                px = blanco
                # letra C (anillo abierto a la derecha)
                rc = R * 0.62
                ang = math.degrees(math.atan2(dy, dx))
                if abs(d - rc) <= grosor / 2 and abs(ang) > 32:
                    px = fondo
                # barra del colón: casi vertical, inclinada, y más larga que la C
                t = math.radians(22)
                perp = dx * math.cos(t) + dy * math.sin(t)
                a = dx * math.sin(t) - dy * math.cos(t)
                if abs(perp) <= grosor * 0.5 and abs(a) <= rc * 1.28:
                    px = fondo
            fila.append(px)
        filas.append(fila)
    # reducir
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            r = g = b = 0
            for j in range(S):
                for i in range(S):
                    p = filas[y * S + j][x * S + i]
                    r += p[0]; g += p[1]; b += p[2]
            k = S * S
            raw += bytes((r // k, g // k, b // k))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    datos = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(datos)

aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'icons')
os.makedirs(aqui, exist_ok=True)
png(os.path.join(aqui, 'icon-192.png'), 192, 0.62)
png(os.path.join(aqui, 'icon-512.png'), 512, 0.62)
png(os.path.join(aqui, 'maskable-512.png'), 512, 0.45)   # zona segura para íconos redondeados de Android
png(os.path.join(aqui, 'apple-touch-icon.png'), 180, 0.62)
print('íconos listos')
