import { Events }  from 'bf6-portal-utils/events/index.ts';
import { Logging } from 'bf6-portal-utils/logging/index.ts';
import { Timers }  from 'bf6-portal-utils/timers/index.ts';

import { CaptureZone }       from './capture-zone.ts';
import { DeploymentManager } from '../search-and-destroy/deployment-manager.ts';
import { Unit }              from '../search-and-destroy/unit.ts';

/**
 * Round DUALSTRIKE :
 *   - 3 zones de capture (A, B et C)
 *   - 30 tickets par equipe
 *   - Victoire : controler 2 zones sur 3 OU epuiser les tickets adverses
 *   - Pas de limite de temps
 */
export class Round {

    // Constantes
    public  static readonly INITIAL_TICKETS     = 30;
    private static readonly _DEPLOY_DELAY_S     = 8;   // secondes avant le deploiement initial
    private static readonly _END_TEARDOWN_MS    = 5_000; // delai avant UndeployAllPlayers

    private static _logger: Logging;
    public static setLogger(logger: Logging): void { this._logger = logger; }

    public static currentRound?: Round;

    // Instance

    private readonly _unitA: Unit;
    private readonly _unitB: Unit;
    private readonly _zoneA: CaptureZone;
    private readonly _zoneB: CaptureZone;
    private readonly _zoneC: CaptureZone;
    private readonly _tickets: Record<1 | 2, number>;
    private readonly _deploymentManager: DeploymentManager;
    private readonly _deployDelay: number;

    private _startTime?:    number;
    private _endTime?:      number;
    private _deathUnsub?:   () => void;
    private _deployInterval?: number;

    private _winningUnit?:   Unit;
    private _winCondition?:  Round.WinCondition;

    // Callbacks
    private readonly _onRoundEnd:                () => void;
    private readonly _onTicketLost?:             (team: 1 | 2, remaining: number) => void;
    private readonly _onZoneCaptured?:           (zone: 'A' | 'B' | 'C', team: 1 | 2) => void;
    private readonly _onZoneNeutralized?:        (zone: 'A' | 'B' | 'C') => void;
    private readonly _onZoneContested?:          (zone: 'A' | 'B' | 'C') => void;
    private readonly _onZoneCapturing?:          (zone: 'A' | 'B' | 'C', team: 1 | 2, percent: number) => void;
    private readonly _onDeploymentReleased?:     () => void;
    private readonly _onDeployCountdownSecond?:  (seconds: number) => void;

    public constructor(params: Round.Params) {
        this._unitA             = params.unitA;
        this._unitB             = params.unitB;
        this._deploymentManager = params.deploymentManager;
        this._deployDelay       = params.deployDelay ?? Round._DEPLOY_DELAY_S;
        this._onRoundEnd        = params.onRoundEnd;
        this._onTicketLost      = params.onTicketLost;
        this._onZoneCaptured    = params.onZoneCaptured;
        this._onZoneNeutralized = params.onZoneNeutralized;
        this._onZoneContested   = params.onZoneContested;
        this._onZoneCapturing   = params.onZoneCapturing;
        this._onDeploymentReleased = params.onDeploymentReleased;
        this._onDeployCountdownSecond = params.onDeployCountdownSecond;

        this._tickets = { 1: Round.INITIAL_TICKETS, 2: Round.INITIAL_TICKETS };

        this._zoneA = new CaptureZone('A', params.zoneAPosition, {
            onCaptured:    (z, t) => { this._onZoneCaptured?.(z.id, t);   this._checkWinConditions(); },
            onNeutralized: (z)    => { this._onZoneNeutralized?.(z.id); },
            onContested:   (z)    => { this._onZoneContested?.(z.id); },
            onCapturing:   (z, t, p) => { this._onZoneCapturing?.(z.id, t, p); },
        });

        this._zoneB = new CaptureZone('B', params.zoneBPosition, {
            onCaptured:    (z, t) => { this._onZoneCaptured?.(z.id, t);   this._checkWinConditions(); },
            onNeutralized: (z)    => { this._onZoneNeutralized?.(z.id); },
            onContested:   (z)    => { this._onZoneContested?.(z.id); },
            onCapturing:   (z, t, p) => { this._onZoneCapturing?.(z.id, t, p); },
        });

        this._zoneC = new CaptureZone('C', params.zoneCPosition, {
            onCaptured:    (z, t) => { this._onZoneCaptured?.(z.id, t);   this._checkWinConditions(); },
            onNeutralized: (z)    => { this._onZoneNeutralized?.(z.id); },
            onContested:   (z)    => { this._onZoneContested?.(z.id); },
            onCapturing:   (z, t, p) => { this._onZoneCapturing?.(z.id, t, p); },
        });

        Round.currentRound = this;

        if (Round._logger.willLog(Logging.LogLevel.Info)) {
            Round._logger.log(`<R> Manche creee (${this._unitA.name} vs ${this._unitB.name})`, Logging.LogLevel.Info);
        }
    }

    /** Demarre le compte a rebours de deploiement puis lance la manche. */
    public start(): void {
        if (this._startTime) {
            Round._logger.log(`<R> Manche deja demarree`, Logging.LogLevel.Warning);
            return;
        }
        this._startTime = Date.now();

        let countdown = this._deployDelay;
        this._onDeployCountdownSecond?.(countdown);

        this._deployInterval = Timers.setInterval(() => {
            countdown--;
            this._onDeployCountdownSecond?.(countdown);
            if (countdown <= 0) {
                Timers.clearInterval(this._deployInterval);
                this._releaseDeployment();
            }
        }, 1_000);
    }

    private _releaseDeployment(): void {
        this._deploymentManager.release();
        this._onDeploymentReleased?.();

        // Ecoute les morts pour decrementer les tickets.
        this._deathUnsub = Events.OnPlayerDied.subscribe((player: mod.Player) => {
            this._handlePlayerDied(player);
        });

        if (Round._logger.willLog(Logging.LogLevel.Info)) {
            Round._logger.log(`<R> Deploiement libere`, Logging.LogLevel.Info);
        }
    }

    private _handlePlayerDied(player: mod.Player): void {
        if (this._endTime) return;

        const teamId = mod.GetObjId(mod.GetTeam(player)) as 1 | 2;
        if (teamId !== 1 && teamId !== 2) return;

        this._tickets[teamId] = Math.max(0, this._tickets[teamId] - 1);

        const unit = teamId === 1 ? this._unitA : this._unitB;
        if (Round._logger.willLog(Logging.LogLevel.Debug)) {
            Round._logger.log(
                `<R> ${unit.name} perd 1 ticket (reste : ${this._tickets[teamId]})`,
                Logging.LogLevel.Debug,
            );
        }

        this._onTicketLost?.(teamId, this._tickets[teamId]);
        this._checkWinConditions();
    }

    private _checkWinConditions(): void {
        if (this._endTime) return;

        // Victoire par controle de 2 zones sur 3
        const zones = [this._zoneA, this._zoneB, this._zoneC];
        const team1Zones = zones.filter(z => z.owner === 1).length;
        const team2Zones = zones.filter(z => z.owner === 2).length;

        if (team1Zones >= 2) {
            return this._end(Round.WinCondition.TwoZonesCaptured, this._unitA);
        }
        if (team2Zones >= 2) {
            return this._end(Round.WinCondition.TwoZonesCaptured, this._unitB);
        }

        // Victoire par epuisement des tickets
        if (this._tickets[1] <= 0) {
            return this._end(Round.WinCondition.TicketsDepleted, this._unitB);
        }
        if (this._tickets[2] <= 0) {
            return this._end(Round.WinCondition.TicketsDepleted, this._unitA);
        }
    }

    private _end(winCondition: Round.WinCondition, winningUnit: Unit): void {
        if (this._endTime) return;
        this._endTime      = Date.now();
        this._winCondition = winCondition;
        this._winningUnit  = winningUnit;

        // Arrete l'ecoute des morts et le deploiement.
        this._deathUnsub?.();
        this._deploymentManager.lock();
        this._zoneA.disable();
        this._zoneB.disable();
        this._zoneC.disable();

        if (Round._logger.willLog(Logging.LogLevel.Info)) {
            Round._logger.log(
                `<R> ${winningUnit.name} gagne la manche (${winCondition})`,
                Logging.LogLevel.Info,
            );
        }

        // Bref delai avant le nettoyage.
        Timers.setTimeout(() => {
            mod.UndeployAllPlayers();
            this._zoneA.remove();
            this._zoneB.remove();
            this._zoneC.remove();
        }, Round._END_TEARDOWN_MS);

        this._onRoundEnd();
    }

    // Getters

    public get tickets():      Record<1 | 2, number>     { return this._tickets; }
    public get zoneA():        CaptureZone               { return this._zoneA; }
    public get zoneB():        CaptureZone               { return this._zoneB; }
    public get zoneC():        CaptureZone               { return this._zoneC; }
    public get winningUnit():  Unit | undefined           { return this._winningUnit; }
    public get winCondition(): Round.WinCondition | undefined { return this._winCondition; }
    public get unitA():        Unit                      { return this._unitA; }
    public get unitB():        Unit                      { return this._unitB; }
}

export namespace Round {
    export enum WinCondition {
        TwoZonesCaptured = 'twoZonesCaptured',
        TicketsDepleted  = 'ticketsDepleted',
    }

    export type Params = {
        unitA:              Unit;
        unitB:              Unit;
        zoneAPosition:      CaptureZone.Position;
        zoneBPosition:      CaptureZone.Position;
        zoneCPosition:      CaptureZone.Position;
        deploymentManager:  DeploymentManager;
        deployDelay?:       number;
        onRoundEnd:         () => void;
        onTicketLost?:      (team: 1 | 2, remaining: number) => void;
        onZoneCaptured?:    (zone: 'A' | 'B' | 'C', team: 1 | 2) => void;
        onZoneNeutralized?: (zone: 'A' | 'B' | 'C') => void;
        onZoneContested?:   (zone: 'A' | 'B' | 'C') => void;
        onZoneCapturing?:   (zone: 'A' | 'B' | 'C', team: 1 | 2, percent: number) => void;
        onDeploymentReleased?: () => void;
        onDeployCountdownSecond?: (seconds: number) => void;
    };
}
