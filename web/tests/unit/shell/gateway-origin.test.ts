import { strict as assert } from 'node:assert/strict';
import test from 'node:test';
import { defaultGatewayAddress } from '../../../src/lib/navigation/app-router';
import { gatewayBaseUrl, gatewayOrigin } from '../../../src/lib/format';

type FakeLocation = { origin: string; host: string };

function withLocation(location: FakeLocation | undefined, run: () => void): void {
  const globals = globalThis as { window?: { location: FakeLocation } };
  const previous = globals.window;
  globals.window = location ? { location } : undefined;
  try {
    run();
  } finally {
    globals.window = previous;
  }
}

test('domain-served dashboard uses the domain without an invented port', () => {
  withLocation({ origin: 'https://exo.example.com', host: 'exo.example.com' }, () => {
    assert.equal(gatewayOrigin(), 'https://exo.example.com');
    assert.equal(gatewayBaseUrl(), 'https://exo.example.com/v1');
    assert.equal(defaultGatewayAddress(), 'exo.example.com');
  });
});

test('domain with an explicit port keeps that port', () => {
  withLocation({ origin: 'https://exo.example.com:8443', host: 'exo.example.com:8443' }, () => {
    assert.equal(gatewayBaseUrl(), 'https://exo.example.com:8443/v1');
    assert.equal(defaultGatewayAddress(), 'exo.example.com:8443');
  });
});

test('local dashboard on the default port is unchanged', () => {
  withLocation({ origin: 'http://127.0.0.1:8686', host: '127.0.0.1:8686' }, () => {
    assert.equal(gatewayBaseUrl(), 'http://127.0.0.1:8686/v1');
    assert.equal(defaultGatewayAddress(), '127.0.0.1:8686');
  });
});

test('without a window the loopback gateway is used', () => {
  withLocation(undefined, () => {
    assert.equal(gatewayOrigin(), 'http://127.0.0.1:8686');
    assert.equal(defaultGatewayAddress(), '127.0.0.1:8686');
  });
});
