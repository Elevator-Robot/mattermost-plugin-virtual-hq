import {build} from 'esbuild';
import {mkdirSync} from 'node:fs';
mkdirSync('dist/webapp', {recursive: true});
await Promise.all([
    build({
        entryPoints: ['webapp/src/index.tsx'], outfile: 'dist/webapp/main.js',
        bundle: true, format: 'iife', minify: true, target: 'es2022',
        loader: {'.css': 'text'}, legalComments: 'linked',
        plugins: [{
            name: 'host-react',
            setup(b) {
                b.onResolve({filter: /^react$/}, () => ({path: 'react', namespace: 'host'}));
                b.onLoad({filter: /.*/, namespace: 'host'}, () => ({contents: 'module.exports = window.React;'}));
            },
        }],
    }),
    build({
        entryPoints: ['webapp/src/engine.ts'], outfile: 'dist/webapp/engine.js',
        bundle: true, format: 'iife', globalName: 'ElevatorRobotHQ',
        minify: true, target: 'es2022', legalComments: 'linked',
        define: {CANVAS_RENDERER: 'true', WEBGL_RENDERER: 'true'},
    }),
]);
