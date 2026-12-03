import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const files={
    '/':'tests/harness.html','/main.js':'dist/webapp/main.js',
    '/react.js':'node_modules/react/umd/react.development.js','/react-dom.js':'node_modules/react-dom/umd/react-dom.development.js',
    '/layout.json':'server/default-office.json',
};
createServer((req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    const file=files[path] || (path.startsWith('/plugins/com.elevatorrobot.virtual-hq/game-assets/') ?
        (path.endsWith('/engine.js')?'dist/webapp/engine.js':`assets/${path.split('/').pop()}`):null);
    if (!file || !/^[a-zA-Z0-9_./-]+$/.test(file) || file.includes('..')) {res.writeHead(404).end();return;}
    try {
        res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.png')?'image/png':file.endsWith('.json')?'application/json':'text/html');
        res.end(readFileSync(resolve(file)));
    } catch {res.writeHead(404).end();}
}).listen(8462,'127.0.0.1');
