import { PageInfo } from "../Util/type";
import type { FirebaseApp, FirebaseOptions } from "firebase/app";
import { getApp, getApps, initializeApp } from "firebase/app";
import * as NLog from "../Util/NLog";

import { getStorage, ref, getDownloadURL } from "firebase/storage";
import JSZip from "jszip";
import PUIController from "./PUIController";

export type NoteServerFirebaseConfig = FirebaseOptions;

let configuredFirebaseConfig: FirebaseOptions | null = null;
let cachedFirebaseApp: FirebaseApp | null = null;

export const configureFirebase = (config: FirebaseOptions) => {
  configuredFirebaseConfig = config;
  cachedFirebaseApp = null;
};

export const resetFirebase = () => {
  configuredFirebaseConfig = null;
  cachedFirebaseApp = null;
};

const getEnvFirebaseConfig = (): FirebaseOptions | null => {
  const env = (typeof process !== "undefined" ? (process as any)?.env : undefined) ??
    (globalThis as any)?.process?.env;

  if (!env) return null;

  const config: FirebaseOptions = {
    apiKey: env.FIREBASE_API_KEY,
    authDomain: env.FIREBASE_AUTH_DOMAIN,
    databaseURL: env.FIREBASE_DATABASE_URL,
    projectId: env.FIREBASE_PROJECT_ID,
    storageBucket: env.FIREBASE_STORAGEBUCKET,
    messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID,
    appId: env.FIREBASE_APP_ID,
    measurementId: env.FIREBASE_MEASUREMENT_ID,
  };

  // If the env is not configured, prevent initializeApp from throwing cryptic errors later.
  if (!config.apiKey || !config.projectId || !config.storageBucket) return null;

  return config;
};

const getFirebaseApp = () => {
  if (cachedFirebaseApp) return cachedFirebaseApp;

  // If the host app already initialized Firebase, reuse it.
  if (getApps().length > 0) {
    cachedFirebaseApp = getApp();
    return cachedFirebaseApp;
  }

  const config = configuredFirebaseConfig ?? getEnvFirebaseConfig();
  if (!config) {
    throw new Error(
      "[NoteServer] Firebase config is missing. Provide an explicit `url` argument, or call `NoteServer.configureFirebase(...)`, or set FIREBASE_* env vars (apiKey/projectId/storageBucket...)."
    );
  }

  cachedFirebaseApp = initializeApp(config);
  return cachedFirebaseApp;
};

// Ncode Formula
const NCODE_SIZE_IN_INCH = (8 * 7) / 600;
const POINT_72DPI_SIZE_IN_INCH = 1 / 72;

const point72ToNcode = (p: number) => {
  const ratio = NCODE_SIZE_IN_INCH / POINT_72DPI_SIZE_IN_INCH;
  return p / ratio;
};

/**
 * Sets PUI symbols for the given page in `PUIController`.
 *
 * @param url - A URL (or raw XML string) of an `.nproj` file.
 *   - Recommended: pass a fully-qualified URL that `fetch()` can read (CORS allowed).
 *     Example: a Firebase Storage download URL that ends with `.../{section}_{owner}_{book}.nproj`.
 *   - If `null`/`undefined`, `NoteServer` will resolve
 *     `nproj/{section}_{owner}_{book}.nproj` from Firebase Storage using your Firebase config.
 *     In that case call `NoteServer.configureFirebase(...)` (or set `FIREBASE_*` env vars).
 *
 * @param pageInfo - Target page information (`{ section, owner, book, page }`).
 */
/**
 * nproj cache.
 * setNprojInPuiController and extractMarginInfo both need the same notebook nproj
 * on every page change. Resolve the download URL and fetch the XML once per notebook
 * (or per explicit url) and share it.
 */
const NPROJ_CACHE_LIMIT = 10;
const nprojXmlCache = new Map<string, Promise<string>>();

const looksLikeXml = (s: string) => s.trim().startsWith("<");

const loadNprojXml = (url: string | null | undefined, pageInfo: PageInfo): Promise<string> => {
  if (url && looksLikeXml(url)) return Promise.resolve(url);

  const sobStr = `${pageInfo.section}_${pageInfo.owner}_${pageInfo.book}.nproj`;
  const key = url || `nproj/${sobStr}`;

  const cached = nprojXmlCache.get(key);
  if (cached) {
    nprojXmlCache.delete(key);
    nprojXmlCache.set(key, cached);
    return cached;
  }

  const loading = (async () => {
    let nprojUrl = url;
    if (!nprojUrl) {
      const storage = getStorage(getFirebaseApp());
      nprojUrl = await getDownloadURL(ref(storage, `nproj/${sobStr}`));
    }
    NLog.log("[NoteServer] Load nproj from the following url => " + nprojUrl);
    const res = await fetch(nprojUrl);
    if (!res.ok) throw new Error(`[NoteServer] nproj download failed: ${res.status}`);
    return res.text();
  })();

  nprojXmlCache.set(key, loading);
  loading.catch(() => nprojXmlCache.delete(key));

  while (nprojXmlCache.size > NPROJ_CACHE_LIMIT) {
    nprojXmlCache.delete(nprojXmlCache.keys().next().value as string);
  }
  return loading;
};

const setNprojInPuiController = async (url: string | null | undefined, pageInfo: PageInfo) => {
  let nprojXml: string;
  try {
    nprojXml = await loadNprojXml(url, pageInfo);
  } catch (err) {
    NLog.log(err);
    throw err;
  }
  // PUIController accepts raw XML as well as a URL
  PUIController.getInstance().fetchOnlyPageSymbols(nprojXml, pageInfo);
};

/**
 * Calculate page margin info
 * -> define X(min/max), Y(min,max)
 */
const extractMarginInfo = async (url: string | null, pageInfo: PageInfo) => {
  const page = pageInfo.page;

  try {
    const nprojXml = await loadNprojXml(url, pageInfo);
    const parser = new DOMParser();
    const doc = parser.parseFromString(nprojXml, "text/xml");

    const section = doc.children[0].getElementsByTagName("section")[0]?.innerHTML;
    const owner = doc.children[0].getElementsByTagName("owner")[0]?.innerHTML;
    const book = doc.children[0].getElementsByTagName("code")[0]?.innerHTML;

    let startPage = doc.children[0].getElementsByTagName("start_page")[0]?.innerHTML;
    const segment_info = doc.children[0].getElementsByTagName("segment_info")
    if (segment_info) {
      const start_page_new = segment_info[0].getAttribute("ncode_start_page");
      startPage = start_page_new;
    }

    const page_item = doc.children[0].getElementsByTagName("page_item")[page - parseInt(startPage)];

    if (page_item === undefined) {
      throw new Error("Page item is undefined");
    }

    NLog.log(`Target SOBP: ${section}(section) ${owner}(owner) ${book}(book) ${page}(page)`);

    let x1, x2, y1, y2, crop_margin, l, t, r, b;

    x1 = parseInt(page_item.getAttribute("x1"));
    x2 = parseInt(page_item.getAttribute("x2"));
    y1 = parseInt(page_item.getAttribute("y1"));
    y2 = parseInt(page_item.getAttribute("y2"));

    crop_margin = page_item.getAttribute("crop_margin");
    const margins = crop_margin.split(",");
    l = parseFloat(margins[0]);
    t = parseFloat(margins[1]);
    r = parseFloat(margins[2]);
    b = parseFloat(margins[3]);

    const Xmin = point72ToNcode(x1) + point72ToNcode(l);
    const Ymin = point72ToNcode(y1) + point72ToNcode(t);
    const Xmax = point72ToNcode(x2) - point72ToNcode(r);
    const Ymax = point72ToNcode(y2) - point72ToNcode(b);

    return { Xmin, Xmax, Ymin, Ymax };
  } catch (err) {
    NLog.log(err);
    throw err;
  }
};


/**
 * Note image cache.
 * The server stores one zip per notebook (all pages, several MB). Download each
 * notebook zip once and keep it, so moving between pages of the same notebook
 * does not download the whole zip again. Only the most recent notebooks are kept.
 */
const NOTE_ZIP_CACHE_LIMIT = 3;
const noteZipCache = new Map<string, Promise<JSZip>>();
const pageImageUrlCache = new Map<string, string>();

const loadNoteZip = (sobStr: string): Promise<JSZip> => {
  const cached = noteZipCache.get(sobStr);
  if (cached) {
    // refresh LRU order
    noteZipCache.delete(sobStr);
    noteZipCache.set(sobStr, cached);
    return cached;
  }

  const loading = (async () => {
    const storage = getStorage(getFirebaseApp());
    const url = await getDownloadURL(ref(storage, `png/${sobStr}`));
    const res = await fetch(url);
    if (!res.ok) throw new Error(`[NoteServer] note image download failed: ${res.status}`);
    return new JSZip().loadAsync(await res.blob());
  })();

  noteZipCache.set(sobStr, loading);
  // do not keep failed downloads
  loading.catch(() => noteZipCache.delete(sobStr));

  while (noteZipCache.size > NOTE_ZIP_CACHE_LIMIT) {
    const oldest = noteZipCache.keys().next().value as string;
    noteZipCache.delete(oldest);
    pageImageUrlCache.forEach((blobUrl, key) => {
      if (key.startsWith(`${oldest}#`)) {
        URL.revokeObjectURL(blobUrl);
        pageImageUrlCache.delete(key);
      }
    });
  }
  return loading;
};

/**
 * GET note image function
 */
const getNoteImage = async (pageInfo: PageInfo, setImageBlobUrl: any) => {
  const sobStr = `/${pageInfo.section}_${pageInfo.owner}_${pageInfo.book}.zip`;
  const page = pageInfo.page;
  const pageKey = `${sobStr}#${page}`;

  const cachedUrl = pageImageUrlCache.get(pageKey);
  if (cachedUrl) {
    setImageBlobUrl(cachedUrl);
    return;
  }

  const zip = await loadNoteZip(sobStr);
  const target = Object.values(zip.files).find((x: any) => {
    const found = x.name.match(/(\d+)_(\d+)_(\d+)_(\d+)\.jpg/);
    return found ? found[4] * 1 === page : false;
  });
  if (!target) return;

  const imageBlob = await target.async("blob");
  const imageBlobUrl = URL.createObjectURL(imageBlob);
  pageImageUrlCache.set(pageKey, imageBlobUrl);
  setImageBlobUrl(imageBlobUrl);
};

const api = {
  extractMarginInfo,
  getNoteImage,
  setNprojInPuiController,
  configureFirebase,
  resetFirebase,
};

export default api;
