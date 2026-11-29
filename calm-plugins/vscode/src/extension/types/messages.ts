import type { ParsedRequirement } from '../services/requirement-parser';
import type { ControlBrowseGroup } from '../services/control-asset-service';

/** Identity of a Hub-sourced control, carried from the picker to the extension host. */
export interface ControlIdentity {
    domain: string;
    controlName: string;
    hubId?: string;
    path?: string;
    variant?: string;
}

/** Identity of a Hub-sourced standard, carried from the palette to the extension host. */
export interface StandardIdentity {
    hubId?: string;
    path?: string;
    variant?: string;
}

export type ExtToWebviewMessage =
    | {
          type: 'modelUpdated';
          json: string;
          source: 'file' | 'ai' | 'text-editor' | 'import';
      }
    | { type: 'hubLoading'; loading: boolean }
    | { type: 'patternsLoaded'; patterns: unknown[] }
    | { type: 'standardNodesLoaded'; nodes: unknown[] }
    | {
          type: 'drillResult';
          json: string;
          label: string;
          filePath: string;
          readonly?: boolean;
      }
    | {
          type: 'definitionResolved';
          nodeId: string;
          controls: Record<string, unknown>;
      }
    | {
          type: 'definitionResolutionFailed';
          nodeId: string;
          error: string;
      }
    | { type: 'controlsChanged' }
    | { type: 'controlBrowseResult'; requestId: string; ok: true; groups: ControlBrowseGroup[] }
    | { type: 'controlBrowseResult'; requestId: string; ok: false; error: string }
    | { type: 'controlDomainResult'; requestId: string; ok: true; group: ControlBrowseGroup }
    | { type: 'controlDomainResult'; requestId: string; ok: false; error: string }
    | { type: 'controlVersionsResult'; requestId: string; ok: true; versions: string[] }
    | { type: 'controlVersionsResult'; requestId: string; ok: false; error: string }
    | {
          type: 'controlResolveResult';
          requestId: string;
          ok: true;
          parsed: ParsedRequirement;
          warnings: string[];
      }
    | { type: 'controlResolveResult'; requestId: string; ok: false; error: string }
    | { type: 'saveControlResult'; requestId: string; ok: true }
    | { type: 'saveControlResult'; requestId: string; ok: false; error: string };

export type WebviewToExtMessage =
    | { type: 'ready' }
    | { type: 'canvasChanged'; json: string }
    | { type: 'drillInto'; label: string; path: string; calmType: string }
    | { type: 'drillUp'; index: number; filePath?: string; readonly?: boolean }
    | { type: 'saveStandardNode'; filename: string; content: string }
    | { type: 'exportDiagram'; format: 'svg' | 'png'; data: string }
    | {
          type: 'resolveDefinitionId';
          nodeId: string;
          curie: string;
          hubId?: string;
          path?: string;
          variant?: string;
      }
    | { type: 'requestImportSvg' }
    | { type: 'requestControlBrowse'; requestId: string }
    | { type: 'requestControlsForDomain'; requestId: string; domain: string }
    | {
          type: 'requestControlVersions';
          requestId: string;
          domain: string;
          controlName: string;
          hubId?: string;
          path?: string;
          variant?: string;
      }
    | {
          type: 'requestControlResolve';
          requestId: string;
          ref: string;
          hubId?: string;
          path?: string;
          variant?: string;
      }
    | { type: 'saveControl'; requestId: string; filename: string; content: string }
    | { type: 'savePattern'; filename: string; content: string }
    | { type: 'requestExportPattern'; doc: string }
    | {
          type: 'openControlInHub';
          ref: string;
          hubId?: string;
          path?: string;
          variant?: string;
      };
