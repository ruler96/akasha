// NB ADR 0018: a preparation container is named by its owner and original, so destroying the names of this owner's originals stops only this owner's containers.
export async function destroyOwnerPreparations({
  ownerId,
  sha256s,
  destroyInstance,
}: {
  ownerId: string;
  sha256s: string[];
  destroyInstance: ({ ownerId, sha256 }: { ownerId: string; sha256: string }) => Promise<void>;
}): Promise<void> {
  const outcomes = await Promise.allSettled(sha256s.map((sha256) => destroyInstance({ ownerId, sha256 })));
  const failure = outcomes.find((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
  if (failure !== undefined) throw failure.reason;
}
