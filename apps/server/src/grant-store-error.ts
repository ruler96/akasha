export enum GrantStoreFailure {
  Unavailable = 'unavailable',
  Malformed = 'malformed',
}

export class GrantStoreError extends Error {
  readonly failure: GrantStoreFailure;

  constructor({ failure }: { failure: GrantStoreFailure }) {
    super(failure);
    this.failure = failure;
  }
}
