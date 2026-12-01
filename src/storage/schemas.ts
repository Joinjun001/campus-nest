import { z } from "zod";

export const SCHEMA_VERSION = 1;

const Id = z.string().regex(/^\d+$/);
const Locator = z.string().regex(/^(course-resource|module-item):\d+$/);
const Timestamp = z.string().datetime({ offset: true });
const Location = z.enum(["course_resource", "module_item"]);

export const CourseInfoSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  courseId: Id,
  name: z.string().nullable(),
  courseCode: z.string().nullable(),
  term: z.string().nullable(),
  canvasBaseUrl: z.string().nullable(),
  updatedAt: Timestamp,
});
export type CourseInfo = z.infer<typeof CourseInfoSchema>;

export const MaterialStatusSchema = z.enum(["not_downloaded", "cached", "stale", "error", "missing"]);
export type MaterialStatus = z.infer<typeof MaterialStatusSchema>;

export const MaterialEntrySchema = z.object({
  resourceLocator: Locator,
  folder: z.string(),
  location: Location,
  title: z.string(),
  fileName: z.string().nullable(),
  moduleName: z.string().nullable(),
  position: z.number().int().nullable(),
  modulePosition: z.number().int().nullable(),
  published: z.boolean().nullable(),
  status: MaterialStatusSchema,
  pageCount: z.number().int().positive().nullable(),
  visualPageCount: z.number().int().nonnegative().nullable(),
  /** 도형·이미지로 판정한 그림 쪽 수. 이 필드가 생기기 전에 받은 자료는 없을 수 있다. */
  figurePageCount: z.number().int().nonnegative().nullable().optional(),
  downloadedAt: Timestamp.nullable(),
});
export type MaterialEntry = z.infer<typeof MaterialEntrySchema>;

export const MaterialsFileSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  courseId: Id,
  listedAt: Timestamp.nullable(),
  materials: z.array(MaterialEntrySchema),
});
export type MaterialsFile = z.infer<typeof MaterialsFileSchema>;

export const PageKindSchema = z.enum(["text", "visual", "empty"]);
export type PageKind = z.infer<typeof PageKindSchema>;

export const PageSchema = z.object({
  page: z.number().int().positive(),
  chars: z.number().int().nonnegative(),
  kind: PageKindSchema,
  /** 다이어그램·사진 같은 그림이 있는 쪽인지. 이 필드가 생기기 전에 받은 자료는 처음 읽을 때 채운다. */
  figure: z.boolean().optional(),
  text: z.string(),
});
export type PageText = z.infer<typeof PageSchema>;

export const PagesFileSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  resourceLocator: Locator,
  pageCount: z.number().int().positive(),
  extractor: z.object({ tool: z.enum(["pdfjs", "pdftotext"]), layout: z.boolean() }),
  pages: z.array(PageSchema),
  /** 그림 쪽(figure)을 판정한 방식. 현재 방식(FIGURE_METHOD)과 다르면 처음 읽을 때 다시 판정한다. */
  figureMethod: z.string().optional(),
});
export type PagesFile = z.infer<typeof PagesFileSchema>;

export const FreshnessSchema = z.object({
  method: z.enum(["listing_field", "http_headers", "ttl"]).nullable(),
  value: z.string().nullable(),
});

export const MetaFileSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  resourceLocator: Locator,
  courseId: Id,
  location: Location,
  resourceId: Id.nullable(),
  moduleId: Id.nullable(),
  moduleItemId: Id.nullable(),
  title: z.string(),
  fileName: z.string().nullable(),
  pageCount: z.number().int().positive(),
  pdfBytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  downloadedAt: Timestamp,
  lastCheckedAt: Timestamp,
  lastError: z.object({ at: Timestamp, reason: z.string() }).nullable(),
  freshness: FreshnessSchema,
  canvasRaw: z.object({
    listing: z.record(z.string(), z.unknown()),
    pdfHeaders: z.record(z.string(), z.string()),
  }),
});
export type MetaFile = z.infer<typeof MetaFileSchema>;

export const ModuleItemKindSchema = z.enum(["pdf", "not_pdf"]);
export type ModuleItemKind = z.infer<typeof ModuleItemKindSchema>;

/** 모듈 항목이 PDF인지 아닌지 열어 본 결과. 목록을 다시 볼 때 브라우저로 다시 열지 않으려고 남긴다. */
export const ModuleItemsFileSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  courseId: Id,
  items: z.record(Id, z.object({ kind: ModuleItemKindSchema, checkedAt: Timestamp })),
});
export type ModuleItemsFile = z.infer<typeof ModuleItemsFileSchema>;
export type ModuleItemClassification = ModuleItemsFile["items"][string];
