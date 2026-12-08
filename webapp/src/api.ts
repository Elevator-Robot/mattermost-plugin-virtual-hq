import type {Action, Snapshot, StateEvent, SocialEvent} from './types';
export const ID = 'com.elevatorrobot.virtual-hq';
import {VERSION} from './version';
export {VERSION} from './version';
export function csrfHeaders(): Record<string, string> {
    const value = typeof document === 'undefined' ? '' : document.cookie.split('; ').find((s) => s.startsWith('MMCSRF='))?.slice(7) || '';
    return {'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', ...(value ? {'X-CSRF-Token': decodeURIComponent(value)} : {})};
}
export const bus = new EventTarget();
export const base = () => `${window.basename || ''}/plugins/${ID}`;
// /public is reserved by Mattermost and bypasses plugin ServeHTTP entirely.
export const asset = (file: string) => `${base()}/game-assets/${file}?v=${VERSION}`;
export class OfficeError extends Error {
    constructor(message: string, public status: number) {super(message);}
}
export async function request<T>(path: string, body?: unknown, method?: string, signal?: AbortSignal): Promise<T> {
    const response = await fetch(`${base()}${path}`, {
        method: method || (body === undefined ? 'GET' : 'POST'), credentials: 'same-origin',
        headers: csrfHeaders(), body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal || AbortSignal.timeout(12000),
    });
    const data = await response.json();
    if (!response.ok) throw new OfficeError(data.error || 'Office request failed', response.status);
    return data;
}
export class OfficeClient {
    readonly clientID = crypto.randomUUID().replaceAll('-', '');
    private sequence = 0;
    private timers: ReturnType<typeof setInterval>[] = [];
    private stopped = true;
    private inFlight = false;
    private inputFlight = false;
    private input = {dx: 0, dy: 0};
    private lastInput = {dx: 0, dy: 0, at: 0};
    private abort = new AbortController();
    constructor(readonly teamID: string, private snapshot: (s: Snapshot) => void, private error: (message: string, fatal?: boolean) => void) {}
    path = (suffix = '') => `/api/office/${this.teamID}${suffix}`;
    async join() {
        if (this.inFlight) return;
        this.inFlight = true;
        try {
            const data = await request<Snapshot>(this.path('/join'), {client_id: this.clientID}, 'POST', this.abort.signal);
            if (this.abort.signal.aborted) return;
            this.sequence = 0;
            this.input = {dx: 0, dy: 0};
            this.snapshot(data);
            this.stopped = false;
            this.error('');
        } catch (e) {
            if (!this.abort.signal.aborted) this.error((e as Error).message, e instanceof OfficeError && [401, 403].includes(e.status));
        } finally {this.inFlight = false;}
    }
    async start() {
        await this.join();
        if (this.abort.signal.aborted) return;
        this.timers.push(setInterval(() => this.sendInput(), 120));
        this.timers.push(setInterval(() => this.action({kind: 'heartbeat'}), 10000));
        this.timers.push(setInterval(() => {
            if (!this.stopped) request<Snapshot>(this.path(), undefined, 'GET', this.abort.signal).then((s) => {
                if (!this.stopped) this.snapshot(s);
            }).catch((e) => this.error(e.message));
        }, 30000));
        bus.addEventListener('reconnect', this.reconnect);
    }
    private reconnect = () => {if (!this.stopped) void this.join();};
    control(dx: number, dy: number) {
        if (this.input.dx === Math.sign(dx) && this.input.dy === Math.sign(dy)) return;
        this.input = {dx: Math.sign(dx), dy: Math.sign(dy)};
        void this.sendInput();
    }
    private async sendInput() {
        if (this.stopped || this.inputFlight) return;
        const {dx, dy} = this.input;
        if (dx === 0 && dy === 0 && this.lastInput.dx === 0 && this.lastInput.dy === 0) return;
        this.lastInput = {dx, dy, at: Date.now()};
        this.inputFlight = true;
        try {
            await request(this.path('/input'), {client_id: this.clientID, seq: ++this.sequence, dx, dy}, 'POST', this.abort.signal);
        } catch (e) {this.handleError(e);}
        finally {this.inputFlight = false;}
    }
    async action(action: Action) {
        if (this.stopped) return;
        if (action.kind !== 'heartbeat' && action.kind !== 'activity') this.control(0, 0);
        try {
            await request(this.path('/action'), {...action, client_id: this.clientID}, 'POST', this.abort.signal);
            this.error('');
        } catch (e) {this.handleError(e);}
    }
    private handleError(e: unknown) {
        if (this.abort.signal.aborted) return;
        const fatal = e instanceof OfficeError && [401, 403, 409].includes(e.status);
        if (fatal) this.stopped = true;
        this.error((e as Error).message, fatal);
    }
    suspend() {
        this.control(0, 0);
        if (!this.stopped) {
            void fetch(`${base()}${this.path('/action')}`, {
                method: 'POST', credentials: 'same-origin', keepalive: true, headers: csrfHeaders(),
                body: JSON.stringify({kind: 'leave', client_id: this.clientID}),
            }).catch(() => {});
        }
        this.stopped = true;
    }
    resume() {void this.join();}
    destroy() {
        this.suspend(); this.abort.abort();
        this.timers.forEach(clearInterval);
        bus.removeEventListener('reconnect', this.reconnect);
    }
}
let enginePromise: Promise<void> | undefined;
export function loadEngine(): Promise<void> {
    if (window.ElevatorRobotHQ?.version === VERSION) return Promise.resolve();
    if (!enginePromise) enginePromise = new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = asset('engine.js');
        script.onload = () => resolve();
        script.onerror = () => {script.remove(); enginePromise = undefined; reject(new Error('Could not load the office engine. Retry when connected.'));};
        document.head.appendChild(script);
    });
    return enginePromise;
}
export function stateMessage(data: StateEvent) {bus.dispatchEvent(new CustomEvent('state', {detail: data}));}
export function socialMessage(data: SocialEvent) {bus.dispatchEvent(new CustomEvent('social', {detail: data}));}
