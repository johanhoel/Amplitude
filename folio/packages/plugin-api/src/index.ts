// @folio/plugin-api (PLAN 9.6): PluginApi, PluginManifest and every option and context type plugins use, plus the
// runtime pieces a plugin and the loader share: the manifest schema, HttpError, ValidationError and definePlugin.
// The testing kit is @folio/plugin-api/testing (9.13).

export type {
  DateStyle,
  PluginApi,
  PluginCollection,
  PluginDatabase,
  PluginFetchInit,
  RichTextInput,
  SanitizePolicy,
} from './api.js';
export {
  API_PART_USES,
  PLUGIN_ID_RE,
  PLUGIN_USES,
  RESERVED_PLUGIN_IDS,
  parsePluginManifest,
  pluginManifestSchema,
} from './manifest.js';
export type { PluginManifest, PluginSettingsSection, PluginUse } from './manifest.js';
export { HttpError, ValidationError } from './errors.js';
export type { MessageVars } from './errors.js';
export { definePlugin } from './define.js';
export type { PluginModule } from './define.js';
export type {
  Analysis,
  AnalysisInput,
  AnalysisStatus,
  DefaultInnerBlock,
  DocumentPanelDef,
  LabelsByLang,
  MetaFieldsDef,
  PluginBlockDef,
  PluginBlockRenderContext,
  PostTypeDef,
  PostTypeSupport,
  TaxonomyDef,
  TokenDef,
} from './content.js';
export type {
  ActionDef,
  ActionResult,
  ActionRunInput,
  ActionScope,
  AdminMenuParent,
  AdminPage,
  AdminPageView,
  ColumnFormat,
  CommandActionInfo,
  CommandDef,
  CommandInfo,
  NoticeDef,
  ResourceColumn,
  ResourceDef,
  ResourceHandle,
  ResourceRow,
  WidgetData,
  WidgetDef,
  WidgetFormat,
} from './admin.js';
export type { AssetDef, ConsentCategory, EnqueuedAssetDef, InlineAssetDef } from './assets.js';
export type {
  ApiRouteDef,
  HttpMethod,
  MiddlewareArea,
  MiddlewareContext,
  MiddlewareDef,
  MiddlewarePhase,
  MiddlewareRenderPageOptions,
  MiddlewareRenderPostOptions,
  PublicRouteCtx,
  PublicRouteDef,
  RateLimit,
  RenderPageOptions,
  RouteCtx,
} from './routes.js';
export type {
  BackupArchiveManifest,
  ChallengeDef,
  ConsentManagerDef,
  ConsentRecord,
  EraserDef,
  ExporterDef,
  JobContext,
  JobHandler,
  Logger,
  MailResult,
  MailTransport,
  MenuItemNode,
  PrivacyGroup,
  PrivacyPageCtx,
  RestoreSource,
  TextActionDef,
  TextActionInfo,
  TextActionInput,
  TextActionOutput,
  TranslationProvider,
  TranslationRequest,
  WebhookEventDef,
} from './services.js';

// Shared types a plugin needs next to the API, so plugins import from one place.
export type * from '@folio/shared/hooks';
export type { Role } from '@folio/shared/caps';
export type { FieldDef, FieldSchema, Option, OptionSource, UploadedFile } from '@folio/shared/fields';
export type { IconKey, PublicIcon, SocialService } from '@folio/shared/icons';
export type {
  HeadItem,
  ImageSizeName,
  ImageSources,
  LanguageLinkView,
  MediaInfo,
  MenuItemView,
  PostQuery,
  PostView,
  RenderContext,
  SafeHtml,
  ThemeTokens,
} from '@folio/shared/render';
export type { Inline, ListJSON, Paragraphs } from '@folio/shared/richtext';
export type { Block, FolioDoc, PostStatus, Supports } from '@folio/shared/schema';
export type { PatternSummary, TemplateSummary } from '@folio/shared/templates';
