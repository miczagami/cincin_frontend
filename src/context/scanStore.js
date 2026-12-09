import { create } from 'zustand';
import { scan as scanApi, cellar as cellarApi } from '../services/api';
import { prepareScanImage } from '../utils/scanImage';

// Backend scan responses are { scanId, confidence, bottle, alternatives, noteRange }.
// The confirm screen reads topCandidate / candidates, so normalise here.
function toScanResult(res) {
  const top = res.bottle ? { ...res.bottle, confidence: res.confidence } : null;
  return { ...res, topCandidate: top, candidates: [top, ...(res.alternatives || [])].filter(Boolean) };
}

/** What the server said went wrong (e.g. the monthly scan limit), else the request's own error */
function messageOf(err) {
  return err?.response?.data?.error || err.message;
}

// The photo of the label the player just scanned, shown on the confirm screen so they can check
// the bottle found is the one they photographed. It lives only in this browser tab, as an object
// URL, and is let go when another scan starts or the scan is reset.
let labelPhotoUrl = null;
function keepLabelPhoto(image) {
  dropLabelPhoto();
  labelPhotoUrl = URL.createObjectURL(image);
  return labelPhotoUrl;
}
function dropLabelPhoto() {
  if (labelPhotoUrl) URL.revokeObjectURL(labelPhotoUrl);
  labelPhotoUrl = null;
}

async function fileToBase64(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

const useScanStore = create((set, get) => ({
  scanResult: null,
  confirmedBottle: null,
  // The bottle just added to the Cellar from a scan, for the Cellar to mark (it then sets this back
  // to null). Not part of the scan, so reset() keeps it.
  cellarAdded: null,
  searchResults: [],
  searchQuery: '',
  isScanning: false,
  isSearching: false,
  isLookingUp: false,
  lookupError: null,
  isSourcing: false,
  scanError: null,
  taxonomyTree: null,

  scanLabel: async (imageFile) => {
    dropLabelPhoto();
    set({ isScanning: true, scanError: null, scanResult: null });
    try {
      let image;
      try {
        image = await prepareScanImage(imageFile);
      } catch {
        // Not an image this browser can open (e.g. a HEIC photo on some browsers)
        const error = "We couldn't open that photo. Try a JPEG or PNG, or take one with the camera.";
        set({ isScanning: false, scanError: error });
        return { success: false, error };
      }
      const imageBase64 = await fileToBase64(image);
      const data = toScanResult(await scanApi.label({ imageBase64, mimeType: image.type }));
      if (!data.topCandidate) {
        set({ isScanning: false, scanError: 'No matching bottle found' });
        return { success: false, error: 'No matching bottle found' };
      }
      // The photo sent is the one Claude read: show the player that one
      data.labelPhoto = keepLabelPhoto(image);
      set({ scanResult: data, isScanning: false });
      return { success: true, data };
    } catch (err) {
      set({ isScanning: false, scanError: messageOf(err) });
      return { success: false, error: messageOf(err) };
    }
  },

  scanBarcode: async (barcodeData) => {
    dropLabelPhoto();
    set({ isScanning: true, scanError: null, scanResult: null });
    try {
      const data = toScanResult(await scanApi.barcode({ barcode: barcodeData }));
      if (!data.topCandidate) {
        set({ isScanning: false, scanError: 'No matching bottle found' });
        return { success: false, error: 'No matching bottle found' };
      }
      set({ scanResult: data, isScanning: false });
      return { success: true, data };
    } catch (err) {
      set({ isScanning: false, scanError: messageOf(err) });
      return { success: false, error: messageOf(err) };
    }
  },

  search: async (query) => {
    if (!query || query.length < 2) { set({ searchResults: [], searchQuery: query }); return; }
    set({ isSearching: true, searchQuery: query, lookupError: null });
    try {
      const results = await scanApi.search({ q: query });
      set({ searchResults: Array.isArray(results) ? results : [], isSearching: false });
    } catch { set({ isSearching: false, searchResults: [] }); }
  },

  clearScanError: () => set({ scanError: null }),

  // Search the web for bottles the catalogue doesn't have. What's found is saved to the
  // catalogue and shown as the search's results.
  lookup: async (query) => {
    set({ isLookingUp: true, lookupError: null });
    try {
      const results = await scanApi.lookup(query);
      const found = Array.isArray(results) ? results : [];
      // The player may have typed on while the web was searched: only show results for what's in the box
      if (get().searchQuery === query) set({ searchResults: found });
      set({ isLookingUp: false, lookupError: found.length ? null : `Couldn't find "${query}" online either` });
      return { success: true, data: found };
    } catch (err) {
      set({ isLookingUp: false, lookupError: messageOf(err) });
      return { success: false, error: messageOf(err) };
    }
  },

  confirmBottle: async (bottleId) => {
    set({ isSourcing: true });
    try {
      const data = await scanApi.confirm(bottleId);
      set({ confirmedBottle: { ...data.bottle, noteRange: data.noteRange }, isSourcing: false });
      return { success: true, data };
    } catch (err) {
      set({ isSourcing: false });
      return { success: false, error: err.message };
    }
  },

  sourceNotes: async (bottleId) => {
    set({ isSourcing: true });
    try {
      const data = await scanApi.sourceNotes(bottleId);
      // Only keep the count and the range — note content stays sealed until the game ends.
      // A bottle just found online has no notes, so no range, until this writes them.
      set((s) => ({
        confirmedBottle: s.confirmedBottle
          ? { ...s.confirmedBottle, noteCount: data.totalNotes, noteRange: data.noteRange ?? s.confirmedBottle.noteRange ?? null }
          : null,
        isSourcing: false,
      }));
      return { success: true, data };
    } catch (err) {
      set({ isSourcing: false });
      return { success: false, error: err.message };
    }
  },

  /** Put a bottle in the player's Cellar without playing it. Resolves to { success, error? }. */
  addToCellar: async (bottleId) => {
    try {
      await cellarApi.add(bottleId);
    } catch (err) {
      // What the server said, if it answered; the screen words a lost connection itself
      return { success: false, error: err?.response?.data?.error };
    }
    // Its tasting notes made ready for when it's played. They stay sealed until a game of it ends,
    // so nothing is shown now, and a failure here doesn't matter: a game sources them again.
    scanApi.sourceNotes(bottleId).catch(() => {});
    set({ cellarAdded: bottleId });
    return { success: true };
  },

  loadTaxonomy: async () => {
    if (get().taxonomyTree) return;
    try { const tree = await scanApi.taxonomyTree(); set({ taxonomyTree: tree }); } catch {}
  },

  searchTaxonomy: async (query) => {
    try { const results = await scanApi.taxonomySearch({ q: query }); return Array.isArray(results) ? results : []; } catch { return []; }
  },

  reset: () => {
    dropLabelPhoto();
    set({
    scanResult: null, confirmedBottle: null, searchResults: [], searchQuery: '',
    isScanning: false, isSearching: false, isLookingUp: false, lookupError: null, isSourcing: false, scanError: null,
    });
  },
}));

export default useScanStore;
