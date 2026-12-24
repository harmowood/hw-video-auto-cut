import { link, lstat, open, rename, rm } from 'node:fs/promises';

/**
 * Codes reported when a filesystem cannot create hard links (exFAT, FAT32, some network shares).
 * EISDIR is how Node on Windows maps ERROR_INVALID_FUNCTION, which exFAT/FAT32 drivers return.
 */
const NO_HARD_LINK = new Set(['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EPERM', 'EISDIR', 'UNKNOWN']);

/**
 * Give a finished private file its final name without ever replacing an existing file.
 * Prefer an exclusive hard link. Without hard-link support, claim the name with an exclusively
 * created empty file and rename over that claim only. Both paths fail if the name is taken.
 */
export async function publishExclusive(
  temporary: string,
  target: string,
  createLink: typeof link = link,
): Promise<void> {
  try {
    await createLink(temporary, target);
    return;
  } catch (error) {
    if (!NO_HARD_LINK.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
  }
  await (await open(target, 'wx')).close();
  // Never replace or remove the claimed name if something else has written to it meanwhile.
  const stillEmpty = async () => {
    const info = await lstat(target);
    return info.isFile() && info.size === 0;
  };
  if (!(await stillEmpty())) throw new Error('Output name was taken while publishing');
  try {
    await rename(temporary, target);
  } catch (error) {
    if (await stillEmpty().catch(() => false)) await rm(target, { force: true });
    throw error;
  }
}
