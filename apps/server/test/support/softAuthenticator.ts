/**
 * A software passkey authenticator for tests. It produces real WebAuthn
 * registration and authentication responses (P-256 keys, "none"
 * attestation, user verification asserted), so the server's verification
 * runs exactly as it does for a browser.
 */
import {isoCBOR} from '@simplewebauthn/server/helpers';
import type {
  AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON
} from '@simplewebauthn/server';
import {createHash, generateKeyPairSync, randomBytes, sign, type KeyObject} from 'node:crypto';

interface StoredCredential {
  id: Buffer;
  privateKey: KeyObject;
  userHandle: string;
  counter: number;
}

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest();
const b64u = (data: Buffer | Uint8Array) => Buffer.from(data).toString('base64url');

const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;
const FLAG_BACKUP_ELIGIBLE = 0x08;
const FLAG_BACKED_UP = 0x10;
const FLAG_ATTESTED_DATA = 0x40;

export class SoftAuthenticator {
  readonly credentials: StoredCredential[] = [];

  /** `synced` sets the backup flags, as a passkey manager that syncs passkeys does. */
  constructor(private readonly origin: string, private readonly rpId: string,
    private readonly options: {synced?: boolean} = {}) {}

  private get backupFlags(): number {
    return this.options.synced ? FLAG_BACKUP_ELIGIBLE | FLAG_BACKED_UP : 0;
  }

  /** Answers navigator.credentials.create(). */
  register(options: PublicKeyCredentialCreationOptionsJSON): RegistrationResponseJSON {
    // A browser refuses when the authenticator holds an excluded credential.
    const held = new Set(this.credentials.map(c => b64u(c.id)));
    if(options.excludeCredentials?.some(c => held.has(c.id))) {
      throw new Error('InvalidStateError: this authenticator already holds a passkey for the account.');
    }
    const {privateKey, publicKey} = generateKeyPairSync('ec', {namedCurve: 'P-256'});
    const jwk = publicKey.export({format: 'jwk'});
    const cosePublicKey = new Map<number, number | Uint8Array>([
      [1, 2], // kty: EC2
      [3, -7], // alg: ES256
      [-1, 1], // crv: P-256
      [-2, Buffer.from(jwk.x!, 'base64url')],
      [-3, Buffer.from(jwk.y!, 'base64url')]
    ]);
    const id = randomBytes(16);
    const credentialIdLength = Buffer.alloc(2);
    credentialIdLength.writeUInt16BE(id.length);
    const authData = Buffer.concat([
      sha256(this.rpId),
      Buffer.from([FLAG_USER_PRESENT | FLAG_USER_VERIFIED | FLAG_ATTESTED_DATA | this.backupFlags]),
      Buffer.alloc(4), // sign counter 0
      Buffer.alloc(16), // AAGUID
      credentialIdLength,
      id,
      Buffer.from(isoCBOR.encode(cosePublicKey))
    ]);
    const attestation = new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]);
    const attestationObject = isoCBOR.encode(attestation as Parameters<typeof isoCBOR.encode>[0]);
    const clientDataJSON = JSON.stringify({type: 'webauthn.create', challenge: options.challenge, origin: this.origin});
    this.credentials.push({id, privateKey, userHandle: options.user.id, counter: 0});
    return {
      id: b64u(id),
      rawId: b64u(id),
      type: 'public-key',
      response: {
        clientDataJSON: b64u(Buffer.from(clientDataJSON)),
        attestationObject: b64u(attestationObject),
        transports: ['internal']
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform'
    };
  }

  /** Answers navigator.credentials.get() with a stored credential (the last one by default). */
  authenticate(options: PublicKeyCredentialRequestOptionsJSON, credential = this.credentials.at(-1)):
    AuthenticationResponseJSON {
    if(!credential) {
      throw new Error('No credential registered.');
    }
    credential.counter++;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(credential.counter);
    const authenticatorData = Buffer.concat([
      sha256(this.rpId), Buffer.from([FLAG_USER_PRESENT | FLAG_USER_VERIFIED | this.backupFlags]), counter
    ]);
    const clientDataJSON = Buffer.from(JSON.stringify({
      type: 'webauthn.get', challenge: options.challenge, origin: this.origin
    }));
    const signature = sign('sha256', Buffer.concat([authenticatorData, sha256(clientDataJSON)]), credential.privateKey);
    return {
      id: b64u(credential.id),
      rawId: b64u(credential.id),
      type: 'public-key',
      response: {
        clientDataJSON: b64u(clientDataJSON),
        authenticatorData: b64u(authenticatorData),
        signature: b64u(signature),
        userHandle: credential.userHandle
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform'
    };
  }
}
