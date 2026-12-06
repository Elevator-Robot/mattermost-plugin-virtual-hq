// Local development host only. This file is never bundled into the plugin.
(() => {
    const id = 'com.elevatorrobot.virtual-hq';
    const banner = document.querySelector('#preview-status');
    let busy = false;
    async function state(path = '/preview/state', body) {
        const response = await fetch(path, {
            method: body === undefined ? 'GET' : 'POST',
            headers: {'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest'},
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Preview request failed');
        banner.textContent = `· ${data.players.length} employee${data.players.length===1?'':'s'} · ${data.layout.floors.length} floor${data.layout.floors.length===1?'':'s'}`;
        return data;
    }
    function install() {
        const toolbar = document.querySelector('.erhq-toolbar');
        if (!toolbar || toolbar.querySelector('.preview-controls')) return;
        const controls = document.createElement('span');
        controls.className = 'preview-controls';
        const label = document.createElement('label');
        label.textContent = 'Demo employees';
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Demo employees');
        for (const count of [1, 4, 5, 20, 50, 100, 500]) {
            const option = document.createElement('option');
            option.value = String(count); option.textContent = String(count); select.append(option);
        }
        const restart = document.createElement('button');
        restart.textContent = 'Restart office';
        restart.title = 'Simulate a plugin restart, preserving the in-memory preview KV data';
        label.append(select); controls.append(label, restart); toolbar.append(controls);
        async function run(path, body, reconnect = false) {
            if (busy) return;
            busy = select.disabled = restart.disabled = true;
            banner.textContent = '· updating…';
            try {
                const data = await state(path, body);
                select.value = String(data.players.length);
                if (reconnect) window.reconnect?.();
                else window.ws[`custom_${id}_reload`]?.({data: {team_id: data.team_id}});
            } catch (error) {
                banner.textContent = `· ${error.message}`;
            } finally {busy = select.disabled = restart.disabled = false;}
        }
        select.addEventListener('change', () => void run('/preview/members', {count: Number(select.value)}));
        restart.addEventListener('click', () => void run('/preview/restart', {}, true));
        void state().then(data => {select.value = String(data.players.length);}).catch(error => {banner.textContent = error.message;});
    }
    new MutationObserver(install).observe(document.querySelector('#root'), {childList: true, subtree: true});
    install();
})();
