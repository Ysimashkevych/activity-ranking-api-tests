import { setWorldConstructor, World } from '@cucumber/cucumber';
import { ApiResponse } from './apiClient';
import { OpenMeteoStub } from './openMeteoStub';

// one stub for the whole run, reset before each scenario in hooks.ts
export const openMeteo = new OpenMeteoStub();

export class ApiWorld extends World {
  readonly openMeteo = openMeteo;
  private lastResponse?: ApiResponse;

  set response(value: ApiResponse) {
    this.lastResponse = value;
  }

  get response(): ApiResponse {
    if (!this.lastResponse) throw new Error('No API call has been made in this scenario yet');
    return this.lastResponse;
  }

  /** response body as an object, failing with the raw body if it wasn't JSON */
  json<T = Record<string, unknown>>(): T {
    const contentType = this.response.headers.get('content-type') ?? '';
    if (!contentType.startsWith('application/json')) {
      throw new Error(`Expected application/json but got "${contentType}"`);
    }
    if (this.response.body === undefined) {
      throw new Error(`Expected a JSON body but got: ${this.response.rawBody.slice(0, 300) || '<empty>'}`);
    }
    return this.response.body as T;
  }
}

setWorldConstructor(ApiWorld);
