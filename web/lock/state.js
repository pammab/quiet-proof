// The unlocked data key lives only in this tab's memory (a non-extractable CryptoKey). null = lock off or still locked.
let key = null;
export const setVaultKey = (k) => { key = k; };
export const vaultKey = () => key;
