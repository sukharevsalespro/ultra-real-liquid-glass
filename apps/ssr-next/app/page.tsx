import * as library from 'ultra-real-liquid-glass';
import { Glass, frosted } from 'ultra-real-liquid-glass';
import { LibraryProbe } from './library-probe';

// Rendered per request, so the e2e run exercises real server rendering rather than build-time HTML.
export const dynamic = 'force-dynamic';

// How React marks what a Server Component receives from a 'use client' module: such an export
// can be rendered or passed on, but its value cannot be read or spread on the server.
const CLIENT_REFERENCE = Symbol.for('react.client.reference');

function kindOnServer(value: unknown): 'client-reference' | 'plain' {
  const isClientReference =
    typeof value === 'function' && (value as { $$typeof?: symbol }).$$typeof === CLIENT_REFERENCE;
  return isClientReference ? 'client-reference' : 'plain';
}

export default function Page() {
  return (
    <main>
      <h1>Ultra Real Liquid Glass: SSR and hydration check</h1>
      <h2>Main entry as this Server Component sees it</h2>
      <p>
        Library version read on the server:{' '}
        <span data-testid="server-library-version">{library.VERSION}</span>
      </p>
      <ul data-testid="server-exports">
        {Object.entries(library).map(([name, value]) => (
          <li key={name} data-export={name} data-kind={kindOnServer(value)}>
            {name}: {kindOnServer(value)}
          </li>
        ))}
      </ul>
      <h2>Glass rendered from this Server Component</h2>
      <Glass
        as="section"
        data-testid="server-glass"
        {...frosted}
        radius={20}
        style={{ maxWidth: '24rem', padding: '1rem 1.25rem' }}
      >
        Rendered on the server as the fallback; the browser picks the renderer after hydration.
      </Glass>
      <h2>Client component</h2>
      <LibraryProbe />
    </main>
  );
}
