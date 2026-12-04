import { IWorldOptions, setWorldConstructor, World } from '@cucumber/cucumber';
import { ApiResponse } from './apiClient';
import { OpenMeteoStub } from './openMeteoStub';

// one stub for the whole run, reset between scenarios (see hooks.ts)
export const openMeteo = new OpenMeteoStub();

export class ApiWorld extends World {
  readonly openMeteo = openMeteo;
  private _response?: ApiResponse;

  constructor(options: IWorldOptions) {
    super(options);
  }

  set response(value: ApiResponse) {
    this._response = value;
  }

  get response(): ApiResponse {
    if (!this._response) throw new Error('No API call has been made in this scenario yet');
    return this._response;
  }

  /** response body as an object, failing with the raw body if it wasn't JSON */
  json<T = Record<string, unknown>>(): T {
    if (this.response.body === undefined) {
      throw new Error(`Expected a JSON body but got: ${this.response.rawBody.slice(0, 300) || '<empty>'}`);
    }
    return this.response.body as T;
  }
}

setWorldConstructor(ApiWorld);
