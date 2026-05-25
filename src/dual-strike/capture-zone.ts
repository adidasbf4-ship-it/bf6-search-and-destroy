import { Events }  from 'bf6-portal-utils/events/index.ts';
import { Logging } from 'bf6-portal-utils/logging/index.ts';
import { Timers }  from 'bf6-portal-utils/timers/index.ts';
import { Vectors } from 'bf6-portal-utils/vectors/index.ts';

/**
 * CaptureZone — zone de conquete style DUALSTRIKE.
 *
 * Regles de capture :
 *   1 joueur  -> 90 s pour completer
 *   2 joueurs -> 85 s
 *   3 joueurs -> 70 s
 *   4+ joueurs -> 60 s (plafond)
 *
 * La progression est suspendue si les deux equipes sont presentes
 * (contestation). Un adversaire qui entre sur une zone deja detenue
 * la reconquiert en faisant descendre la progression de 90 -> 0
 * (neutralisation) avant de pouvoir la capturer a son tour.
 */
export class CaptureZone {

    // Duree de capture selon le nombre de joueurs (en secondes).
    private static readonly _CAPTURE_TIMES: Record<number, number> = {
        1: 90,
        2: 85,
        3: 70,
        4: 60,
    };

    /** Progression maximale = 90 unites (equivalent a 100 %). */
    public static readonly MAX_PROGRESS = 90;

    private static readonly _ZONES = new Map<number, CaptureZone>();
    private static _logger: Logging;

    public static setLogger(logger: Logging): void {
        this._logger = logger;
    }

    /** Vitesse de capture en unites/tick (= unites/seconde). */
    private static _getCaptureSpeed(playerCount: number): number {
        const effective = Math.min(Math.max(playerCount, 0), 4);
        if (effective === 0) return 0;
        return CaptureZone.MAX_PROGRESS / CaptureZone._CAPTURE_TIMES[effective];
    }

    static {
        // Inscription aux evenements Portal une seule fois pour toutes les instances.
        Events.OnPlayerEnterCapturePoint.subscribe((player: mod.Player, capturePoint: mod.CapturePoint) => {
            const zone = CaptureZone._ZONES.get(mod.GetObjId(capturePoint));
            zone?._handlePlayerEnter(player);
        });

        Events.OnPlayerExitCapturePoint.subscribe((player: mod.Player, capturePoint: mod.CapturePoint) => {
            const zone = CaptureZone._ZONES.get(mod.GetObjId(capturePoint));
            zone?._handlePlayerLeave(player);
        });
    }

    // Instance

    public readonly id: 'A' | 'B' | 'C';

    private _captureProgress  = 0;
    private _capturingTeam: 0 | 1 | 2 = 0;
    private _owner:          0 | 1 | 2 = 0;
    private _contested        = false;

    private readonly _players: Record<1 | 2, Set<number>> = {
        1: new Set(),
        2: new Set(),
    };

    private _capturePoint?: mod.CapturePoint;
    private _capturePointId?: number;
    private _disabled        = false;
    private _tickInterval?:  number;

    private _onCaptured?:    (zone: CaptureZone, team: 1 | 2) => void;
    private _onNeutralized?: (zone: CaptureZone) => void;
    private _onContested?:   (zone: CaptureZone) => void;
    private _onCapturing?:   (zone: CaptureZone, team: 1 | 2, percent: number) => void;

    public constructor(
        id: 'A' | 'B' | 'C',
        position: CaptureZone.Position,
        callbacks: CaptureZone.Callbacks,
    ) {
        this.id              = id;
        this._onCaptured    = callbacks.onCaptured;
        this._onNeutralized = callbacks.onNeutralized;
        this._onContested   = callbacks.onContested;
        this._onCapturing   = callbacks.onCapturing;

        // Spawn du Point de capture a la position donnee.
        this._capturePoint = mod.SpawnObject(
            mod.RuntimeSpawn_Common.CapturePoint,
            mod.CreateVector(position.x, position.y, position.z),
            Vectors.getRotationVector(position.orientation ?? 0),
        ) as mod.CapturePoint;

        this._capturePointId = mod.GetObjId(this._capturePoint);
        CaptureZone._ZONES.set(this._capturePointId, this);

        // Tick de capture toutes les secondes.
        this._tickInterval = Timers.setInterval(() => this._tick(), 1_000);

        if (CaptureZone._logger.willLog(Logging.LogLevel.Info)) {
            CaptureZone._logger.log(
                `<CZ> Zone-${id} creee (id=${this._capturePointId}) a <${position.x}, ${position.y}, ${position.z}>`,
                Logging.LogLevel.Info,
            );
        }
    }

    private _handlePlayerEnter(player: mod.Player): void {
        if (this._disabled) return;
        const teamId = mod.GetObjId(mod.GetTeam(player)) as 1 | 2;
        if (teamId !== 1 && teamId !== 2) return;
        this._players[teamId].add(mod.GetObjId(player));
    }

    private _handlePlayerLeave(player: mod.Player): void {
        const teamId = mod.GetObjId(mod.GetTeam(player)) as 1 | 2;
        if (teamId !== 1 && teamId !== 2) return;
        this._players[teamId].delete(mod.GetObjId(player));
    }

    private _tick(): void {
        if (this._disabled) return;

        const count1 = this._players[1].size;
        const count2 = this._players[2].size;

        // Contestation
        const nowContested = count1 > 0 && count2 > 0;
        if (nowContested && !this._contested) {
            this._contested = true;
            this._onContested?.(this);
        } else if (!nowContested) {
            this._contested = false;
        }
        if (this._contested) return;

        // Equipe active
        const activeTeam: 0 | 1 | 2 = count1 > 0 ? 1 : count2 > 0 ? 2 : 0;
        if (activeTeam === 0) return;

        // Changement d'equipe capturante
        if (this._capturingTeam !== activeTeam) {
            const prev = this._capturingTeam;
            this._capturingTeam = activeTeam;
            // Reinitialise la progression UNIQUEMENT sur zone neutre.
            // Sur une zone detenue, l'adversaire part de 90 pour descendre.
            if (this._owner === 0 && prev !== 0) {
                this._captureProgress = 0;
            }
        }

        const speed = CaptureZone._getCaptureSpeed(this._players[activeTeam].size);

        // Reconquete
        if (this._owner !== 0 && this._owner !== activeTeam) {
            this._captureProgress = Math.max(0, this._captureProgress - speed);
            if (this._captureProgress <= 0) {
                this._owner           = 0;
                this._captureProgress = 0;
                this._onNeutralized?.(this);
            }
            return;
        }

        // Deja detenue par l'equipe active
        if (this._owner === activeTeam) return;

        // Capture normale
        this._captureProgress = Math.min(CaptureZone.MAX_PROGRESS, this._captureProgress + speed);
        this._onCapturing?.(this, activeTeam, this.capturePercent);

        if (this._captureProgress >= CaptureZone.MAX_PROGRESS) {
            this._owner = activeTeam;
            if (CaptureZone._logger.willLog(Logging.LogLevel.Info)) {
                CaptureZone._logger.log(
                    `<CZ> Zone-${this.id} capturee par T${activeTeam}`,
                    Logging.LogLevel.Info,
                );
            }
            this._onCaptured?.(this, activeTeam);
        }
    }

    // Getters

    public get capturePercent(): number {
        return Math.round((this._captureProgress / CaptureZone.MAX_PROGRESS) * 100);
    }

    public get owner(): 0 | 1 | 2         { return this._owner; }
    public get capturingTeam(): 0 | 1 | 2  { return this._capturingTeam; }
    public get contested(): boolean        { return this._contested; }

    // Cycle de vie

    public disable(): void {
        this._disabled = true;
    }

    public remove(): void {
        this._disabled = true;
        Timers.clearInterval(this._tickInterval);

        if (this._capturePoint && this._capturePointId !== undefined) {
            CaptureZone._ZONES.delete(this._capturePointId);
            mod.UnspawnObject(this._capturePoint);
            this._capturePoint   = undefined;
            this._capturePointId = undefined;
        }
    }
}

export namespace CaptureZone {
    export type Position = {
        x: number;
        y: number;
        z: number;
        orientation?: number;
    };

    export type Callbacks = {
        onCaptured?:    (zone: CaptureZone, team: 1 | 2) => void;
        onNeutralized?: (zone: CaptureZone) => void;
        onContested?:   (zone: CaptureZone) => void;
        onCapturing?:   (zone: CaptureZone, team: 1 | 2, percent: number) => void;
    };
}
