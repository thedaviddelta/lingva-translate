import '@testing-library/jest-dom';

// jsdom predates AbortSignal.throwIfAborted.
AbortSignal.prototype.throwIfAborted ??= function () {
    if (this.aborted) throw this.reason || new DOMException("Aborted", "AbortError");
};
