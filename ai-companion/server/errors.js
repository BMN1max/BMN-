'use strict';
/* Errors the API may show to a member. `message` is always safe to send to the browser: no provider text, no keys, no content. */
class CompanionError extends Error {
  constructor(code, status, message, extra = {}) {
    super(message);
    this.name = 'CompanionError';
    this.code = code;
    this.status = status;
    Object.assign(this, extra);   // e.g. retryAfterSec, field, resetsAt
  }
}

class ValidationError extends CompanionError {
  constructor(message, field) { super('invalid_request', 400, message, { field }); this.name = 'ValidationError'; }
}

// Thrown by provider adapters. Internal: the conversation service converts it to a CompanionError.
class ProviderError extends Error {
  constructor(code, message, { status = 0, retryable = false, retryAfterMs = 0, detail = '' } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;            // auth | bad_request | rate_limited | unavailable | network | timeout | bad_response
    this.status = status;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
    this.detail = detail;        // short machine label from the provider (e.g. "invalid_api_key"); never conversation text
  }
}

class StorageError extends Error {
  constructor(code, message) { super(message); this.name = 'StorageError'; this.code = code; }   // storage_not_ready | storage_error
}

module.exports = { CompanionError, ValidationError, ProviderError, StorageError };
