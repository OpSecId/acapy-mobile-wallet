import {askar} from '@openwallet-foundation/askar-nodejs';
import {KdfMethod, registerAskar, Store, StoreKeyMethod, type Session} from '@openwallet-foundation/askar-shared';

let registered = false;

/** Askar error code for an insert whose category and name already exist. */
export const ASKAR_DUPLICATE = 3;

/**
 * Opens (or creates) the Askar store. Every entry, its value and its tags are
 * encrypted at rest with `key`, a raw key from `generateStoreKey()`.
 *
 * `uri` is "sqlite://path.db" or "sqlite://:memory:" for development and
 * tests, or "postgres://user:pass@host:port/db" in production.
 */
export async function openStore({uri, key}: {uri: string; key: string}): Promise<Store> {
  if(!registered) {
    registerAskar({askar});
    registered = true;
  }
  const keyMethod = new StoreKeyMethod(KdfMethod.Raw);
  try {
    return await Store.open({uri, keyMethod, passKey: key});
  } catch(openError) {
    // A missing store is created. Any other failure (such as a wrong key)
    // also makes provisioning fail; report the original error then.
    try {
      return await Store.provision({uri, keyMethod, passKey: key, recreate: false});
    } catch {
      throw openError;
    }
  }
}

/** A new random store key. Keep it secret: it decrypts the whole store. */
export function generateStoreKey(): string {
  if(!registered) {
    registerAskar({askar});
    registered = true;
  }
  return Store.generateRawKey();
}

/** Runs `fn` in an Askar transaction, committing on success. */
export async function inTransaction<T>(store: Store, fn: (session: Session) => Promise<T>): Promise<T> {
  const session = await store.transaction().open();
  try {
    const result = await fn(session);
    await session.commit();
    return result;
  } catch(error) {
    await session.rollback().catch(() => {});
    throw error;
  }
}

/** Runs `fn` with a plain (non-transactional) Askar session. */
export async function withSession<T>(store: Store, fn: (session: Session) => Promise<T>): Promise<T> {
  const session = await store.openSession();
  try {
    return await fn(session);
  } finally {
    await session.close();
  }
}

export type {Store};
