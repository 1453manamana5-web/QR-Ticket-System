import {defineConfig, type Plugin} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const directory = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(directory, '../..');
const fixture = (name:string) => path.join(directory, 'fixtures', name);

// These aliases exist only in this separate build. The production entry points,
// authorization checks, Firestore rules and deployment configs stay unchanged.
function fixtureBoundary():Plugin {
  return {
    name:'counter-design-fixture-boundary',
    enforce:'pre',
    resolveId(source) {
      if (source === 'firebase/firestore') return fixture('firestore.ts');
      if (source === 'firebase/auth') return fixture('auth.ts');
      if (/firebaseClient(?:\.ts)?$/.test(source)) return fixture('client.ts');
      if (/(?:^|\/)semantic(?:\.ts)?$/.test(source)) return fixture('semantic.ts');
      if (/^(?:@firebase|firebase)(?:\/|$)/.test(source)) {
        throw new Error('A Firebase SDK import reached the design preview: ' + source);
      }
      return null;
    },
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue;
        const forbidden = Object.keys(item.modules).filter(id =>
          /node_modules\/(?:@firebase|firebase)\//.test(id) ||
          /(?:management-app|reception-app)\/src\/firebaseClient\./.test(id) ||
          /semantic\.worker\./.test(id));
        if (forbidden.length) throw new Error('Production networking leaked into preview: ' + forbidden.join(', '));
      }
      this.emitFile({type:'asset',fileName:'preview-isolation.json',source:JSON.stringify({
        sampleData:true,productionFirebase:false,networkRequests:false,
        implementation:'Original CounterManagerApp with an isolated in-memory Firebase adapter',
      },null,2)});
    },
  };
}

export default defineConfig({
  root:directory,
  base:'./',
  publicDir:false,
  plugins:[fixtureBoundary(),react()],
  resolve:{dedupe:['react','react-dom']},
  server:{fs:{allow:[repository]}},
  build:{outDir:path.join(directory,'dist'),emptyOutDir:true,sourcemap:false},
});

