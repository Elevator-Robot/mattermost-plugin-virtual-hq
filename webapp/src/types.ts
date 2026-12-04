export type Point = {x: number; y: number};
export type Avatar = {skin: number; hair: number; hair_color: number; shirt: number; style: number; accessory: number};
export type Player = Point & {
    user_id: string; name: string; username: string; desk_id: number;
    avatar: Avatar; status: string; floor: string; direction: number;
    posture: string; viewing: boolean;
};
export type OfficeObject = {
    id: string; kind: string; label: string; floor: string; x: number; y: number;
    w: number; h: number; solid: boolean; block_h?: number; room?: string; seat?: Point;
};
export type Desk = {id: number; floor: string; x: number; y: number; seat: Point};
export type Room = {id: string; name: string; floor: string; x: number; y: number; w: number; h: number; style: string; door: string};
export type Layout = {
    version: number; name: string; width: number; height: number; tile_size: number;
    floors: {id: string; name: string; spawn: Point}[]; rooms: Room[];
    objects: OfficeObject[]; desks: Desk[]; expansion?: unknown;
};
export type Features = {speech: boolean; reactions: boolean; calls: boolean};
export type Settings = {
    version: number; enabled: boolean; eligible_team_ids: string[];
    inactivity_seconds: number; features: Features; accessories: number[];
    wardrobe?: Record<string, number[]>;
    room_channels: Record<string, Record<string, string>>;
};
export type Snapshot = {
    team_id: string; self_id: string; admin: boolean; layout: Layout; players: Player[];
    sequence: number; server_time: number; features: Features; accessories: number[];
    wardrobe?: Record<string, number[]>;
    inactivity_seconds: number; channels: Record<string, {id: string; name: string; slug?: string}>;
};
export type StateEvent = Pick<Snapshot, 'team_id' | 'players' | 'sequence' | 'server_time'>;
export type SocialEvent = {team_id: string; user_id: string; text: string; kind: string; expires_at: number};
export type Selection = {kind: 'player'; id: string} | {kind: 'object'; id: string} | {kind: 'room'; id: string};
export type Action = {kind: string; target?: string; text?: string; x?: number; y?: number};
export type GameAPI = {
    update(state: StateEvent): void; bubble(event: SocialEvent): void;
    control(dx: number, dy: number): void; zoom(change: number): void;
    map(): void; focus(): void; pause(paused: boolean): void; destroy(): void;
    elevator(): void; options(reducedMotion: boolean, labels: boolean): void;
    cancelInteraction(): void;
};
export type GameHandlers = {input(dx: number, dy: number): void; action(a: Action): void; select(s: Selection, at?: Point): void; ready(): void; error(message: string): void};
export type Store = {getState(): any; subscribe(fn: () => void): () => void};
export type Registry = {
    registerRootComponent(component: React.ComponentType): string;
    registerMainMenuAction(label: string, action: () => void, icon?: React.ReactNode): string;
    registerChannelHeaderButtonAction(icon: React.ReactNode, action: () => void, label: string, tooltip: string): string;
    registerWebSocketEventHandler(event: string, fn: (message: {data: any}) => void): void;
    unregisterWebSocketEventHandler(event: string): void;
    registerReconnectHandler(fn: () => void): void;
    unregisterReconnectHandler(): void;
    unregisterComponent(id: string): void;
};
declare global {
    interface Window {
        basename?: string;
        registerPlugin(id: string, plugin: unknown): void;
        ElevatorRobotHQ?: {version?: string; createOfficeGame(host: HTMLElement, snapshot: Snapshot, handlers: GameHandlers): GameAPI};
        WebappUtils?: {browserHistory?: {push(path: string): void}};
    }
}
