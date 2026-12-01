#!/usr/bin/env python3
"""Independent RFC 8291 receiver + RFC 8292 verifier written with the `cryptography` package (not the Node code path).
usage: crosscheck_receiver.py <json>   json = {body, ua_private, auth, vapid_header, vapid_public, now}
prints the decrypted plaintext (utf-8) and VAPID verification result as JSON."""
import sys, json, base64, hmac, hashlib
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

def b64d(s): return base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))
def hkdf_extract(salt, ikm): return hmac.new(salt, ikm, hashlib.sha256).digest()
def hkdf_expand(prk, info, n):
    out, t, i = b'', b'', 1
    while len(out) < n:
        t = hmac.new(prk, t + info + bytes([i]), hashlib.sha256).digest(); out += t; i += 1
    return out[:n]

d = json.loads(sys.argv[1])
body = b64d(d['body']); ua_priv_raw = b64d(d['ua_private']); auth = b64d(d['auth'])
salt, rs, idlen = body[:16], int.from_bytes(body[16:20], 'big'), body[20]
as_pub = body[21:21 + idlen]; ct = body[21 + idlen:]
assert rs == 4096 and idlen == 65, (rs, idlen)
ua_key = ec.derive_private_key(int.from_bytes(ua_priv_raw, 'big'), ec.SECP256R1())
ua_pub = ua_key.public_key().public_bytes(__import__('cryptography.hazmat.primitives.serialization', fromlist=['x']).Encoding.X962,
                                           __import__('cryptography.hazmat.primitives.serialization', fromlist=['x']).PublicFormat.UncompressedPoint)
shared = ua_key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_pub))
prk_key = hkdf_extract(auth, shared)
ikm = hkdf_expand(prk_key, b'WebPush: info\x00' + ua_pub + as_pub, 32)
prk = hkdf_extract(salt, ikm)
cek = hkdf_expand(prk, b'Content-Encoding: aes128gcm\x00', 16)
nonce = hkdf_expand(prk, b'Content-Encoding: nonce\x00', 12)
rec = AESGCM(cek).decrypt(nonce, ct, None)
j = len(rec) - 1
while rec[j] == 0: j -= 1
assert rec[j] == 2, 'last record delimiter missing'
plain = rec[:j].decode('utf-8')

res = {'plaintext': plain}
if d.get('vapid_header'):
    h = d['vapid_header']; t = h.split('t=')[1].split(',')[0]; k = h.split('k=')[1].strip()
    hdr, claims, sig = t.split('.'); s = b64d(sig); assert len(s) == 64
    pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), b64d(k))
    try:
        pub.verify(encode_dss_signature(int.from_bytes(s[:32], 'big'), int.from_bytes(s[32:], 'big')), (hdr + '.' + claims).encode(), ec.ECDSA(hashes.SHA256()))
        res['vapid_ok'] = True
    except Exception as e:
        res['vapid_ok'] = False
    res['claims'] = json.loads(b64d(claims)); res['k_matches'] = (k == d['vapid_public'])
print(json.dumps(res))
