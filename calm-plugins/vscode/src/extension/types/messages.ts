/**
 * Solution metadata surfaced when drilling into a governed standard node that
 * links to a CALM solution. Shape matches calm-hub-ui's
 * `visualizer/contracts/editor-contracts.ts` `SolutionMetadata` so the two
 * editors stay protocol-compatible.
 */
import type { LocalSchema } from '../../core/local-schema';
import type { ParsedRequirement } from '../services/requirement-parser';
import type { ControlBrowseGroup } from '../services/control-asset-service';

export interface SolutionMetadata {
    id?: string;
    name: string;
    disposition?: string;
    dispositionGuidance?: string;
    coreAndCommon?: string;
    capabilities?: string;
    reuseModel?: string;
    provider?: string;
    resources?: string;
}

/**
 * Flattened ADR entry surfaced to the webview. ADR ids are only unique within a
 * namespace, so `namespace` is part of the identity.
 */
export interface AdrEntry {
    namespace: string;
    id: number;
    title: string;
    status: string;
}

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

/** What the canvas shows of the problems in its document. */
export interface CanvasProblems {
    /** The messages for each node, by `unique-id`. A relationship's are on each node it connects. */
    nodes: Record<string, { errors: string[]; warnings: string[] }>;
    /** Totals for the document, which include problems that no node shows. */
    errors: number;
    warnings: number;
    /** What the check covered. */
    checked: { nodes: number; controls: number };
}

export type ModelKind = 'nodes' | 'relationships' | 'flows';

/** A node, relationship or flow of the shown document. */
export interface ModelElement {
    kind: ModelKind;
    id: string;
}

/** A Standard that the host read for a pattern. */
export interface ReadStandard {
    url: string;
    node: Record<string, unknown>;
    definitionId: string;
}

export type ExtToWebviewMessage =
    | { type: 'selectElement'; element: ModelElement }
    | {
          type: 'modelUpdated';
          json: string;
          source: 'file' | 'ai' | 'text-editor' | 'import';
          /** After `drillUp`: how many breadcrumbs stay. 0 is the root, also when the file that the user chose is missing. */
          drillLevel?: number;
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
          solution?: SolutionMetadata;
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
    | { type: 'saveControlResult'; requestId: string; ok: false; error: string }
    | { type: 'schemasResult'; requestId: string; patternSchema?: string; localSchemas: LocalSchema[] }
    | { type: 'standardsResult'; requestId: string; standards: ReadStandard[] }
    | { type: 'canvasProblems'; problems: CanvasProblems | null }
    /** The user pressed the save key in the canvas. The canvas answers with `saveDocument`. */
    | { type: 'saveRequested'; requestId: number };

export type WebviewToExtMessage =
    | { type: 'ready' }
    | { type: 'canvasChanged'; json: string; base: string }
    | { type: 'showProblems' }
    | { type: 'saveDocument'; requestId: number }
    /** No element removes the highlight. */
    | { type: 'revealElement'; element?: ModelElement }
    | { type: 'requestSchemas'; requestId: string; patternRef?: string }
    /** The Standards that a pattern names with `$ref`. */
    | { type: 'requestStandards'; requestId: string; urls: string[] }
    | { type: 'drillInto'; label: string; path: string; calmType: string }
    | { type: 'drillUp'; index: number }
    | { type: 'requestGenerateSpec' }
    | { type: 'saveStandardNode'; filename: string; content: string }
    | { type: 'exportDiagram'; format: 'svg' | 'png'; data: string }
    | { type: 'resolveDefinitionId'; nodeId: string; curie: string; hubId?: string; path?: string; variant?: string }
    | { type: 'openDefinition'; curie: string; hubId?: string; path?: string; variant?: string }
    | { type: 'requestImportSvg' }
    | { type: 'requestExportBundle' }
    | { type: 'requestImportBundle' }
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
