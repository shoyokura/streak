// Minimal, dependency-free WebAuthn (passkey) verification for Workers.
// Supports ES256 (P-256, used by Apple/Google/most passkeys) and RS256
// (Windows Hello). Attestation "none" — we trust the device the owner enrolls.

const enc = new TextEncoder();

export const b64u = {
  encode(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  decode(str) {
    const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '==='.slice((s.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

export const randomB64u = (n = 32) => b64u.encode(crypto.getRandomValues(new Uint8Array(n)));
export const sha256 = async (data) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));

const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Decode one CBOR item at `pos`. Returns [value, nextPos]. Maps become Map. */
export function cbor(buf, pos = 0) {
  const ib = buf[pos++];
  const major = ib >> 5;
  let info = ib & 31;
  let len = info;
  if (info === 24) len = buf[pos++];
  else if (info === 25) { len = (buf[pos] << 8) | buf[pos + 1]; pos += 2; }
  else if (info === 26) { len = ((buf[pos] << 24) >>> 0) + (buf[pos + 1] << 16) + (buf[pos + 2] << 8) + buf[pos + 3]; pos += 4; }
  else if (info === 27) { let v = 0; for (let i = 0; i < 8; i++) v = v * 256 + buf[pos + i]; len = v; pos += 8; }
  else if (info > 27 && major !== 7) throw new Error('cbor: indefinite lengths unsupported');
  switch (major) {
    case 0: return [len, pos];
    case 1: return [-1 - len, pos];
    case 2: return [buf.slice(pos, pos + len), pos + len];
    case 3: return [new TextDecoder().decode(buf.slice(pos, pos + len)), pos + len];
    case 4: { const a = []; for (let i = 0; i < len; i++) { let v; [v, pos] = cbor(buf, pos); a.push(v); } return [a, pos]; }
    case 5: { const m = new Map(); for (let i = 0; i < len; i++) { let k, v; [k, pos] = cbor(buf, pos); [v, pos] = cbor(buf, pos); m.set(k, v); } return [m, pos]; }
    case 7: return [info === 20 ? false : info === 21 ? true : null, pos];
    default: throw new Error('cbor: unsupported major type ' + major);
  }
}

function parseAuthData(ad) {
  const rpIdHash = ad.slice(0, 32);
  const flags = ad[32];
  const counter = ((ad[33] << 24) >>> 0) + (ad[34] << 16) + (ad[35] << 8) + ad[36];
  const out = { rpIdHash, flags, counter, up: !!(flags & 1), uv: !!(flags & 4) };
  if (flags & 0x40) {
    const idLen = (ad[53] << 8) | ad[54];
    out.credId = ad.slice(55, 55 + idLen);
    out.coseKey = cbor(ad, 55 + idLen)[0];
  }
  return out;
}

function coseToJwk(m) {
  const kty = m.get(1), alg = m.get(3);
  if (kty === 2 && alg === -7 && m.get(-1) === 1) {
    return { alg: -7, jwk: { kty: 'EC', crv: 'P-256', x: b64u.encode(m.get(-2)), y: b64u.encode(m.get(-3)), ext: true } };
  }
  if (kty === 3 && alg === -257) {
    return { alg: -257, jwk: { kty: 'RSA', n: b64u.encode(m.get(-1)), e: b64u.encode(m.get(-2)), alg: 'RS256', ext: true } };
  }
  throw new Error('unsupported key type');
}

function checkClient(clientDataJSON, type, challenge, origin) {
  const c = JSON.parse(new TextDecoder().decode(clientDataJSON));
  if (c.type !== type) throw new Error('wrong ceremony type');
  if (c.challenge !== challenge) throw new Error('challenge mismatch');
  if (c.origin !== origin) throw new Error('origin mismatch');
}

/** Verify a navigator.credentials.create() response. */
export async function verifyRegistration({ credential, challenge, origin, rpId }) {
  const clientDataJSON = b64u.decode(credential.response.clientDataJSON);
  checkClient(clientDataJSON, 'webauthn.create', challenge, origin);
  const att = cbor(b64u.decode(credential.response.attestationObject))[0];
  const ad = parseAuthData(att.get('authData'));
  if (!eq(ad.rpIdHash, await sha256(rpId))) throw new Error('rp mismatch');
  if (!ad.up) throw new Error('user not present');
  if (!ad.credId) throw new Error('no credential data');
  const { alg, jwk } = coseToJwk(ad.coseKey);
  return { id: b64u.encode(ad.credId), alg, jwk, counter: ad.counter };
}

/** ECDSA signatures from authenticators are DER; WebCrypto wants raw r||s. */
function derToRaw(der) {
  let p = 2;
  const read = () => {
    if (der[p++] !== 2) throw new Error('bad DER');
    let len = der[p++];
    let v = der.slice(p, p + len); p += len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    const out = new Uint8Array(32); out.set(v, 32 - v.length); return out;
  };
  const r = read(), s = read();
  const raw = new Uint8Array(64); raw.set(r); raw.set(s, 32); return raw;
}

/** Verify a navigator.credentials.get() response against a stored passkey. */
export async function verifyAssertion({ credential, challenge, origin, rpId, passkey }) {
  const clientDataJSON = b64u.decode(credential.response.clientDataJSON);
  checkClient(clientDataJSON, 'webauthn.get', challenge, origin);
  const authData = b64u.decode(credential.response.authenticatorData);
  const ad = parseAuthData(authData);
  if (!eq(ad.rpIdHash, await sha256(rpId))) throw new Error('rp mismatch');
  if (!ad.up) throw new Error('user not present');
  const signed = new Uint8Array(authData.length + 32);
  signed.set(authData); signed.set(await sha256(clientDataJSON), authData.length);
  const sig = b64u.decode(credential.response.signature);
  const jwk = JSON.parse(passkey.jwk);
  let ok;
  if (passkey.alg === -7) {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, derToRaw(sig), signed);
  } else {
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, signed);
  }
  if (!ok) throw new Error('bad signature');
  if (passkey.counter > 0 && ad.counter > 0 && ad.counter <= passkey.counter) throw new Error('cloned authenticator?');
  return { counter: ad.counter };
}
