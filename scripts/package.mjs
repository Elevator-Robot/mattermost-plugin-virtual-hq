import {cpSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync} from 'node:fs';
import {resolve, join, dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const m = JSON.parse(readFileSync('plugin.json', 'utf8'));
mkdirSync('dist', {recursive: true});
const staging = mkdtempSync(resolve('dist/staging-'));
try {
    const root = join(staging, m.id);
    mkdirSync(root);
    execFileSync('python3', ['scripts/licenses.py'], {stdio: 'inherit'});
    cpSync('dist/GO-LICENSES.txt', join(root, 'GO-LICENSES.txt'));
    cpSync('dist/NPM-LICENSES.txt', join(root, 'NPM-LICENSES.txt'));
    for (const [platform, file] of Object.entries(m.server.executables)) {
        const [GOOS, GOARCH] = platform.split('-');
        mkdirSync(dirname(join(root, file)), {recursive: true});
        execFileSync('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', join(root, file), './server'], {
            stdio: 'inherit', env: {...process.env, GOOS, GOARCH, CGO_ENABLED: '0'},
        });
    }
    mkdirSync(join(root, 'webapp/dist'), {recursive: true});
    for (const f of readdirSync('dist/webapp')) cpSync(`dist/webapp/${f}`, join(root, 'webapp/dist', f));
    for (const file of ['plugin.json', 'LICENSE', 'README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md']) cpSync(file, join(root, file));
    // Deployment observations change after release; keep them in the source
    // checkout, not inside an otherwise immutable installation archive.
    cpSync('docs', join(root, 'docs'), {recursive: true, filter: (path) => !path.endsWith('DEPLOYMENT.md')});
    cpSync('assets', join(root, 'assets'), {recursive: true});
    const file = resolve(`dist/${m.id}-${m.version}.tar.gz`);
    execFileSync('tar', ['-czf', file, '-C', staging, m.id]);
    const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
    writeFileSync(`${file}.sha256`, `${sha}  ${file.split('/').pop()}\n`);
    console.log(`Packaged ${file} (${sha})`);
} finally {
    // Only this invocation's fresh staging directory is removed.
    rmSync(staging, {recursive: true, force: true});
}
