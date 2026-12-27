/* ============================================================================
 * FamilyTree Data Store (v2 Individual-Graph Model)
 * Handles invariants, serial-monogamy mutations, Undo/Redo (25 steps),
 * image resize/flatten/JPEG conversion, debounced atomic save to server.py,
 * and flush verification for safe shutdown.
 * ============================================================================ */

window.FamilyStore = (function() {
    'use strict';

    const MAX_UNDO = 25;
    const SAVE_DEBOUNCE_MS = 280;
    const MAX_IMAGE_WIDTH = 480;
    const OFF_WHITE_BG = '#f6f5f0';

    function clone(obj) {
        if (typeof structuredClone === 'function') return structuredClone(obj);
        return JSON.parse(JSON.stringify(obj));
    }

    function slugify(str) {
        return String(str || '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '')
            .slice(0, 24);
    }

    function randomToken(len = 6) {
        const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
        let out = '';
        for (let i = 0; i < len; i++) {
            out += chars[Math.floor(Math.random() * chars.length)];
        }
        return out;
    }

    function generatePersonId(db) {
        let candidate = `p_${randomToken(8)}`;
        while (db.people[candidate]) {
            candidate = `p_${randomToken(8)}`;
        }
        return candidate;
    }

    function generateMarriageId(db) {
        let candidate = `m_${randomToken(8)}`;
        while (db.marriages[candidate]) {
            candidate = `m_${randomToken(8)}`;
        }
        return candidate;
    }

    function suggestBranchLabel(name) {
        const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
            return `${parts[parts.length - 1]} Branch`;
        }
        return 'New Branch';
    }

    const SAFE_LINK_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);

    const LINK_DOMAIN_LABELS = [
        // Exact or subdomain matches (ordered most-specific first)
        { domains: ['maps.google.com', 'maps.app.goo.gl'], label: 'google maps' },
        { domains: ['music.youtube.com'], label: 'youtube music' },
        { domains: ['open.spotify.com', 'spotify.com', 'spoti.fi'], label: 'spotify' },
        { domains: ['facebook.com', 'fb.com', 'fb.me', 'fb.watch', 'fb.gg', 'facebook.me'], label: 'facebook' },
        { domains: ['instagram.com', 'instagr.am', 'ig.me'], label: 'instagram' },
        { domains: ['whatsapp.com', 'wa.me', 'wa.link'], label: 'whatsapp' },
        { domains: ['messenger.com', 'm.me'], label: 'messenger' },
        { domains: ['twitter.com', 'x.com', 't.co'], label: 'x' },
        { domains: ['linkedin.com', 'lnkd.in'], label: 'linkedin' },
        { domains: ['youtube.com', 'youtu.be'], label: 'youtube' },
        { domains: ['telegram.org', 'telegram.me', 't.me'], label: 'telegram' },
        { domains: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'], label: 'tiktok' },
        { domains: ['snapchat.com', 'snap.com'], label: 'snapchat' },
        { domains: ['pinterest.com', 'pin.it'], label: 'pinterest' },
        { domains: ['reddit.com', 'redd.it'], label: 'reddit' },
        { domains: ['github.com', 'git.io'], label: 'github' },
        { domains: ['gitlab.com'], label: 'gitlab' },
        { domains: ['threads.net', 'threads.com'], label: 'threads' },
        { domains: ['bsky.app'], label: 'bluesky' },
        { domains: ['mastodon.social'], label: 'mastodon' },
        { domains: ['discord.com', 'discord.gg', 'discordapp.com'], label: 'discord' },
        { domains: ['signal.me', 'signal.org'], label: 'signal' },
        { domains: ['flickr.com', 'flic.kr'], label: 'flickr' },
        { domains: ['tumblr.com', 't.umblr.com'], label: 'tumblr' },
        { domains: ['medium.com'], label: 'medium' },
        { domains: ['substack.com'], label: 'substack' },
        { domains: ['wikipedia.org'], label: 'wikipedia' },
        { domains: ['vimeo.com'], label: 'vimeo' },
        { domains: ['twitch.tv'], label: 'twitch' },
        { domains: ['skype.com'], label: 'skype' },
        { domains: ['zoom.us'], label: 'zoom' }
    ];

    const SECOND_LEVEL_TLDS = new Set([
        'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'me.uk',
        'com.au', 'net.au', 'org.au', 'edu.au',
        'co.in', 'net.in', 'org.in', 'gov.in', 'ac.in',
        'co.nz', 'co.za', 'co.jp', 'co.kr', 'com.br', 'com.mx', 'com.sg'
    ]);

    function normalizeLinkUrl(rawUrl) {
        const trimmed = String(rawUrl || '').trim();
        if (!trimmed) return '';
        let candidate = trimmed;
        if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
            if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) {
                candidate = `mailto:${candidate}`;
            } else {
                candidate = `https://${candidate}`;
            }
        }
        try {
            const parsed = new URL(candidate);
            if (!SAFE_LINK_SCHEMES.has(parsed.protocol)) return '';
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                if (!parsed.hostname || !parsed.hostname.includes('.')) return '';
            }
            return parsed.href;
        } catch {
            return '';
        }
    }

    function detectLinkLabel(rawUrl) {
        const normalized = normalizeLinkUrl(rawUrl);
        if (!normalized) return 'link';
        try {
            const parsed = new URL(normalized);
            if (parsed.protocol === 'mailto:') return 'email';
            if (parsed.protocol === 'tel:') return 'phone';
            const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
            const path = parsed.pathname.toLowerCase();
            if (host === 'goo.gl' && path.startsWith('/maps')) {
                return 'google maps';
            }
            for (const entry of LINK_DOMAIN_LABELS) {
                for (const d of entry.domains) {
                    if (host === d || host.endsWith(`.${d}`)) {
                        return entry.label;
                    }
                }
            }
            const cleanedHost = host.replace(/^(m|mobile|web|app|l)\./, '');
            const parts = cleanedHost.split('.').filter(Boolean);
            if (parts.length >= 3) {
                const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
                if (SECOND_LEVEL_TLDS.has(lastTwo)) {
                    return parts[parts.length - 3];
                }
            }
            if (parts.length >= 2) {
                return parts[parts.length - 2];
            }
            return parts[0] || 'link';
        } catch {
            return 'link';
        }
    }

    function normalizePersonLinks(rawLinks) {
        if (!Array.isArray(rawLinks)) return [];
        const out = [];
        const seen = new Set();
        for (const item of rawLinks) {
            if (!item || typeof item !== 'object') continue;
            const url = normalizeLinkUrl(item.url);
            if (!url || seen.has(url)) continue;
            seen.add(url);
            const rawLabel = String(item.label || '').trim();
            const label = rawLabel || detectLinkLabel(url);
            out.push({ url, label });
        }
        return out;
    }

    function isAnonymousPerson(person) {
        if (!person) return true;
        return !String(person.name || '').trim() && !String(person.nickname || '').trim();
    }

    function getParentMarriageId(db, personId) {
        for (const m of Object.values(db.marriages)) {
            if (Array.isArray(m.children) && m.children.includes(personId)) {
                return m.id;
            }
        }
        return null;
    }

    function getHusbandMarriages(db, hid) {
        const listed = Array.isArray(db.husbandWifeOrder[hid]) ? db.husbandWifeOrder[hid] : [];
        const result = [];
        const seen = new Set();
        for (const mid of listed) {
            const m = db.marriages[mid];
            if (m && m.husbandId === hid && !seen.has(mid)) {
                result.push(mid);
                seen.add(mid);
            }
        }
        for (const m of Object.values(db.marriages)) {
            if (m.husbandId === hid && !seen.has(m.id)) {
                result.push(m.id);
                seen.add(m.id);
            }
        }
        return result;
    }

    function getWifeMarriages(db, wid) {
        const listed = Array.isArray(db.wifeMarriageOrder[wid]) ? db.wifeMarriageOrder[wid] : [];
        const result = [];
        const seen = new Set();
        for (const mid of listed) {
            const m = db.marriages[mid];
            if (m && m.wifeId === wid && !seen.has(mid)) {
                result.push(mid);
                seen.add(mid);
            }
        }
        for (const m of Object.values(db.marriages)) {
            if (m.wifeId === wid && !seen.has(m.id)) {
                result.push(m.id);
                seen.add(m.id);
            }
        }
        return result;
    }

    function getMarriagesOf(db, personId) {
        const p = db.people[personId];
        if (!p) return [];
        if (p.gender === 'M') return getHusbandMarriages(db, personId);
        if (p.gender === 'F') return getWifeMarriages(db, personId);
        return [];
    }

    function hasChildren(db, personId) {
        const mids = getMarriagesOf(db, personId);
        return mids.some(mid => (db.marriages[mid].children || []).length > 0);
    }

    function isBranchHead(db, personId) {
        return db.branches.some(b => b.rootId === personId);
    }

    function isUnlinked(db, personId) {
        if (getParentMarriageId(db, personId)) return false;
        return getMarriagesOf(db, personId).length === 0;
    }

    function isAncestor(db, possibleAncestorId, targetId) {
        if (!possibleAncestorId || !targetId || possibleAncestorId === targetId) return false;
        const visited = new Set([targetId]);
        const queue = [targetId];
        while (queue.length) {
            const cur = queue.shift();
            const pmId = getParentMarriageId(db, cur);
            if (!pmId) continue;
            const m = db.marriages[pmId];
            for (const pid of [m.husbandId, m.wifeId]) {
                if (pid === possibleAncestorId) return true;
                if (pid && !visited.has(pid)) {
                    visited.add(pid);
                    queue.push(pid);
                }
            }
        }
        return false;
    }

    function findRootBranchIndex(db, personId) {
        // Walk up paternal chain (fallback maternal) to find the branch containing personId
        let cur = personId;
        const seen = new Set();
        while (cur && !seen.has(cur)) {
            seen.add(cur);
            const idx = db.branches.findIndex(b => b.rootId === cur);
            if (idx !== -1) return idx;
            const pmId = getParentMarriageId(db, cur);
            if (pmId) {
                cur = db.marriages[pmId].husbandId;
                continue;
            }
            const p = db.people[cur];
            if (p && p.gender === 'F') {
                const wms = getWifeMarriages(db, cur);
                if (wms.length) {
                    cur = db.marriages[wms[wms.length - 1]].husbandId;
                    continue;
                }
            }
            break;
        }
        return -1;
    }

    function ensureNormalized(db) {
        if (!db.husbandWifeOrder) db.husbandWifeOrder = {};
        if (!db.wifeMarriageOrder) db.wifeMarriageOrder = {};
        if (!db.daughterStatus) db.daughterStatus = {};
        if (!Array.isArray(db.branches)) db.branches = [];

        // Keep husbandWifeOrder / wifeMarriageOrder synchronized and prune empties
        const newH = {};
        const newW = {};
        for (const pid of Object.keys(db.people)) {
            const hm = getHusbandMarriages(db, pid);
            if (hm.length) newH[pid] = hm;
            const wm = getWifeMarriages(db, pid);
            if (wm.length) newW[pid] = wm;
        }
        db.husbandWifeOrder = newH;
        db.wifeMarriageOrder = newW;

        // Clear placeholderStatus on any marriage that is now the wife's LAST (real) marriage
        for (const [wid, mids] of Object.entries(db.wifeMarriageOrder)) {
            const lastMid = mids[mids.length - 1];
            if (db.marriages[lastMid] && db.marriages[lastMid].placeholderStatus) {
                db.marriages[lastMid].placeholderStatus = '';
            }
            void wid;
        }

        // Clear daughterStatus for anyone who doesn't have BOTH a parent marriage AND >=1 marriage
        const hasParent = new Set();
        for (const m of Object.values(db.marriages)) {
            for (const cid of m.children || []) hasParent.add(cid);
        }
        for (const pid of Object.keys(db.daughterStatus)) {
            const isMarriedDaughter = db.people[pid] &&
                db.people[pid].gender === 'F' &&
                hasParent.has(pid) &&
                (db.wifeMarriageOrder[pid] || []).length > 0;
            if (!isMarriedDaughter || !String(db.daughterStatus[pid] || '').trim()) {
                delete db.daughterStatus[pid];
            }
        }

        // Branch invariants:
        // Remove invalid roots, parented people, and married females
        const seenRoots = new Set();
        db.branches = db.branches.filter(b => {
            if (!b || !db.people[b.rootId] || seenRoots.has(b.rootId)) return false;
            if (hasParent.has(b.rootId)) return false;
            const p = db.people[b.rootId];
            if (p.gender === 'F' && (db.wifeMarriageOrder[b.rootId] || []).length > 0) return false;
            seenRoots.add(b.rootId);
            return true;
        });

        // Ensure every unparented male and unparented unmarried female/unknown is in branches
        for (const p of Object.values(db.people)) {
            if (seenRoots.has(p.id) || hasParent.has(p.id)) continue;
            if (p.gender === 'F' && (db.wifeMarriageOrder[p.id] || []).length > 0) continue;
            db.branches.push({
                id: `b_${p.id}`,
                rootId: p.id,
                label: suggestBranchLabel(p.name),
                pinnedGen: null
            });
            seenRoots.add(p.id);
        }
    }

    function ensureMarriage(db, hid, wid) {
        for (const m of Object.values(db.marriages)) {
            if (m.husbandId === hid && m.wifeId === wid) {
                return m.id;
            }
        }
        const mid = generateMarriageId(db, hid, wid);
        db.marriages[mid] = {
            id: mid,
            husbandId: hid,
            wifeId: wid,
            year: '',
            children: [],
            placeholderStatus: ''
        };
        if (!Array.isArray(db.husbandWifeOrder[hid])) db.husbandWifeOrder[hid] = [];
        db.husbandWifeOrder[hid].push(mid);
        if (!Array.isArray(db.wifeMarriageOrder[wid])) db.wifeMarriageOrder[wid] = [];
        db.wifeMarriageOrder[wid].push(mid);
        return mid;
    }

    function removeMarriageRecord(db, mid) {
        const m = db.marriages[mid];
        if (!m) return;
        const { husbandId, wifeId } = m;
        delete db.marriages[mid];
        if (Array.isArray(db.husbandWifeOrder[husbandId])) {
            db.husbandWifeOrder[husbandId] = db.husbandWifeOrder[husbandId].filter(id => id !== mid);
            if (!db.husbandWifeOrder[husbandId].length) delete db.husbandWifeOrder[husbandId];
        }
        if (Array.isArray(db.wifeMarriageOrder[wifeId])) {
            db.wifeMarriageOrder[wifeId] = db.wifeMarriageOrder[wifeId].filter(id => id !== mid);
            if (!db.wifeMarriageOrder[wifeId].length) delete db.wifeMarriageOrder[wifeId];
        }
    }

    function createAnonymousPerson(db, gender = null) {
        const id = generatePersonId(db, 'anon');
        db.people[id] = {
            id,
            name: '',
            nickname: '',
            gender,
            birthYear: '',
            deathYear: '',
            deceased: false,
            note: ''
        };
        return id;
    }

    function insertBranchAfter(db, afterIndex, rootId, label, pinnedGen) {
        const entry = {
            id: `b_${rootId}`,
            rootId,
            label: label || 'New Branch',
            pinnedGen: Number.isFinite(pinnedGen) ? pinnedGen : null
        };
        if (afterIndex >= 0 && afterIndex < db.branches.length) {
            db.branches.splice(afterIndex + 1, 0, entry);
        } else {
            db.branches.push(entry);
        }
    }

    function removeChildFromMarriage(db, childId) {
        const pmId = getParentMarriageId(db, childId);
        if (!pmId) return null;
        const m = db.marriages[pmId];
        m.children = m.children.filter(id => id !== childId);
        return pmId;
    }

    function getParentSlotAvailability(db, targetId) {
        const target = db.people[targetId];
        if (!target) {
            return {
                canAdd: false,
                mode: 'none',
                hasParentMarriage: false,
                fatherAvailable: false,
                motherAvailable: false,
                fatherId: null,
                motherId: null,
                reason: 'Person not found.'
            };
        }
        const pmId = getParentMarriageId(db, targetId);
        if (!pmId) {
            return {
                canAdd: true,
                mode: 'both',
                hasParentMarriage: false,
                fatherAvailable: true,
                motherAvailable: true,
                fatherId: null,
                motherId: null,
                reason: ''
            };
        }
        const pm = db.marriages[pmId];
        const father = pm.husbandId ? db.people[pm.husbandId] : null;
        const mother = pm.wifeId ? db.people[pm.wifeId] : null;
        const fatherAvailable = !father || isAnonymousPerson(father);
        const motherAvailable = !mother || isAnonymousPerson(mother);

        if (fatherAvailable && !motherAvailable) {
            return {
                canAdd: true,
                mode: 'father',
                hasParentMarriage: true,
                marriageId: pmId,
                fatherAvailable: true,
                motherAvailable: false,
                fatherId: pm.husbandId || null,
                motherId: pm.wifeId || null,
                slotPersonId: pm.husbandId || null,
                reason: ''
            };
        }
        if (!fatherAvailable && motherAvailable) {
            return {
                canAdd: true,
                mode: 'mother',
                hasParentMarriage: true,
                marriageId: pmId,
                fatherAvailable: false,
                motherAvailable: true,
                fatherId: pm.husbandId || null,
                motherId: pm.wifeId || null,
                slotPersonId: pm.wifeId || null,
                reason: ''
            };
        }
        if (fatherAvailable && motherAvailable) {
            return {
                canAdd: false,
                mode: 'none',
                hasParentMarriage: true,
                marriageId: pmId,
                fatherAvailable: true,
                motherAvailable: true,
                fatherId: pm.husbandId || null,
                motherId: pm.wifeId || null,
                reason: 'Anonymous father and mother slots already exist. Click either to edit.'
            };
        }
        return {
            canAdd: false,
            mode: 'none',
            hasParentMarriage: true,
            marriageId: pmId,
            fatherAvailable: false,
            motherAvailable: false,
            fatherId: pm.husbandId || null,
            motherId: pm.wifeId || null,
            reason: 'Both father and mother are already assigned.'
        };
    }

    function getOtherParentCandidates(db, { childId, primaryParentId }) {
        // primaryParentId has known gender ('M' or 'F')
        const primary = db.people[primaryParentId];
        if (!primary || !primary.gender) return { candidates: [], defaultId: '__NEW__' };
        const otherGender = primary.gender === 'M' ? 'F' : 'M';

        const seen = new Set();
        const candidates = [];
        let existingOtherId = null;

        if (childId && db.people[childId]) {
            const pmId = getParentMarriageId(db, childId);
            if (pmId) {
                const pm = db.marriages[pmId];
                const cand = otherGender === 'M' ? pm.husbandId : pm.wifeId;
                if (cand && db.people[cand]) {
                    existingOtherId = cand;
                    candidates.push({ id: cand, person: db.people[cand], reason: 'Existing parent' });
                    seen.add(cand);
                }
            }
        }

        const spouseMids = getMarriagesOf(db, primaryParentId);
        let lastSpouseId = null;
        spouseMids.forEach((mid, idx) => {
            const m = db.marriages[mid];
            const spId = primary.gender === 'M' ? m.wifeId : m.husbandId;
            if (!spId || !db.people[spId]) return;
            lastSpouseId = spId;
            if (!seen.has(spId)) {
                candidates.push({
                    id: spId,
                    person: db.people[spId],
                    reason: idx === spouseMids.length - 1 ? 'Current spouse' : 'Previous spouse'
                });
                seen.add(spId);
            }
        });

        candidates.push({
            id: '__NEW__',
            person: null,
            label: otherGender === 'M' ? 'New Father' : 'New Mother',
            gender: otherGender
        });

        let defaultId = '__NEW__';
        if (existingOtherId) defaultId = existingOtherId;
        else if (lastSpouseId) defaultId = lastSpouseId;

        return { candidates, defaultId, otherGender };
    }

    function normalizeLegacyIfNeeded(rawDb) {
        if (rawDb && rawDb.version === 2 && rawDb.people && !Array.isArray(rawDb.people)) {
            const db = clone(rawDb);
            ensureNormalized(db);
            return db;
        }
        return rawDb;
    }

    function processImageToJpegDataUrl(fileOrBlob, maxWidth = MAX_IMAGE_WIDTH) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(fileOrBlob);
            const img = new Image();
            img.onload = () => {
                try {
                    const natW = img.naturalWidth || img.width;
                    const natH = img.naturalHeight || img.height;
                    if (!natW || !natH) throw new Error('Invalid image dimensions.');
                    const scale = natW > maxWidth ? (maxWidth / natW) : 1;
                    const w = Math.max(1, Math.round(natW * scale));
                    const h = Math.max(1, Math.round(natH * scale));
                    const canvas = document.createElement('canvas');
                    canvas.width = w;
                    canvas.height = h;
                    const ctx = canvas.getContext('2d');
                    // Fill off-white background for images with transparency
                    ctx.fillStyle = OFF_WHITE_BG;
                    ctx.fillRect(0, 0, w, h);
                    ctx.drawImage(img, 0, 0, w, h);
                    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
                    URL.revokeObjectURL(url);
                    resolve(dataUrl);
                } catch (err) {
                    URL.revokeObjectURL(url);
                    reject(err);
                }
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Could not decode image.'));
            };
            img.src = url;
        });
    }

    async function fetchImageAsDataUrl(src) {
        try {
            const resp = await fetch(src, { cache: 'no-store' });
            if (!resp.ok) return null;
            const blob = await resp.blob();
            return await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(blob);
            });
        } catch (_) {
            return null;
        }
    }

    function create(initialDb, opts = {}) {
        const {
            imageIds = [],
            serverAvailable = false,
            writable = false,
            onChange = null,
            onSaveStatus = null
        } = opts;

        let db = normalizeLegacyIfNeeded(initialDb);
        const imageSet = new Set(imageIds || []);
        const imageVersions = new Map(); // personId -> timestamp cache buster
        const undoStack = [];
        const redoStack = [];

        let dirty = false;
        let saveTimer = null;
        let activeSavePromise = null;
        const pendingImagePromises = new Set();
        let lastSaveError = null;

        function emitSaveStatus(status, detail = '') {
            if (onSaveStatus) onSaveStatus(status, detail);
        }

        function emitChange(reason = 'update') {
            if (onChange) onChange(db, reason);
        }

        function getImageUrl(personId) {
            if (db.useImages === false) return '';
            const dir = db.imageDir === undefined ? 'db/images' : (db.imageDir || '');
            if (!dir) return '';
            if (serverAvailable && !imageSet.has(personId)) return '';
            const ver = imageVersions.get(personId);
            return ver ? `${dir}/${personId}.jpg?v=${ver}` : `${dir}/${personId}.jpg`;
        }

        function pushUndoEntry(prevDb, label, imageOp = null) {
            undoStack.push({ db: prevDb, label, imageOp });
            if (undoStack.length > MAX_UNDO) undoStack.shift();
            redoStack.length = 0;
        }

        async function executeSave() {
            if (!serverAvailable || !writable) {
                dirty = false;
                return { ok: true, localOnly: true };
            }
            if (!dirty) return { ok: true };

            const snapshot = clone(db);
            dirty = false;
            emitSaveStatus('saving');

            try {
                const resp = await fetch('/api/save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ db: snapshot })
                });
                const data = await resp.json().catch(() => ({}));
                if (!resp.ok || !data.ok) {
                    dirty = true;
                    lastSaveError = data.error || `HTTP ${resp.status}`;
                    emitSaveStatus('error', lastSaveError);
                    throw new Error(lastSaveError);
                }
                lastSaveError = null;
                emitSaveStatus('saved', data.savedAt || '');
                return data;
            } catch (err) {
                dirty = true;
                lastSaveError = err.message || String(err);
                emitSaveStatus('error', lastSaveError);
                throw err;
            }
        }

        function scheduleSave() {
            dirty = true;
            if (!serverAvailable || !writable) {
                emitSaveStatus('local');
                return;
            }
            emitSaveStatus('pending');
            if (saveTimer) clearTimeout(saveTimer);
            saveTimer = setTimeout(() => {
                saveTimer = null;
                activeSavePromise = executeSave().catch(() => {});
            }, SAVE_DEBOUNCE_MS);
        }

        async function flushSaves() {
            if (saveTimer) {
                clearTimeout(saveTimer);
                saveTimer = null;
            }
            if (activeSavePromise) {
                await activeSavePromise.catch(() => {});
            }
            if (pendingImagePromises.size) {
                await Promise.all([...pendingImagePromises]);
            }
            // Loop in case another save got dirtied while flushing
            if (dirty) {
                await executeSave();
            }
            if (lastSaveError) {
                throw new Error(lastSaveError);
            }
        }

        function applyMutation(label, mutator) {
            const prevDb = clone(db);
            const draft = clone(db);
            const result = mutator(draft);
            if (!result || result.ok === false) {
                return result || { ok: false, error: 'Action could not be completed.' };
            }
            ensureNormalized(draft);
            pushUndoEntry(prevDb, label, null);
            db = draft;
            scheduleSave();
            emitChange(label);
            return { ...result, ok: true };
        }

        async function applyImageChange(personId, nextDataUrl) {
            const prevUrl = getImageUrl(personId);
            const prevDataUrl = prevUrl ? await fetchImageAsDataUrl(prevUrl) : null;
            const prevHad = imageSet.has(personId);
            const imageOp = { personId, prevHad, prevDataUrl, nextDataUrl };

            if (nextDataUrl) {
                if (serverAvailable && writable) {
                    const p = fetch('/api/upload-image', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ personId, dataUrl: nextDataUrl })
                    }).then(async r => {
                        const res = await r.json().catch(() => ({}));
                        if (!r.ok || !res.ok) throw new Error(res.error || 'Image upload failed.');
                        imageSet.add(personId);
                        imageVersions.set(personId, Date.now());
                        return res;
                    });
                    pendingImagePromises.add(p);
                    try {
                        await p;
                    } finally {
                        pendingImagePromises.delete(p);
                    }
                } else {
                    imageSet.add(personId);
                    imageVersions.set(personId, Date.now());
                }
            } else {
                if (serverAvailable && writable) {
                    const p = fetch('/api/delete-image', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ personId })
                    }).then(async r => {
                        const res = await r.json().catch(() => ({}));
                        if (!r.ok || !res.ok) throw new Error(res.error || 'Image delete failed.');
                        imageSet.delete(personId);
                        imageVersions.set(personId, Date.now());
                        return res;
                    });
                    pendingImagePromises.add(p);
                    try {
                        await p;
                    } finally {
                        pendingImagePromises.delete(p);
                    }
                } else {
                    imageSet.delete(personId);
                    imageVersions.set(personId, Date.now());
                }
            }

            if (window.FamilyGraph && window.FamilyGraph.clearImageCache) {
                window.FamilyGraph.clearImageCache(personId);
            }
            pushUndoEntry(clone(db), nextDataUrl ? 'Update avatar' : 'Remove avatar', imageOp);
            emitChange('image');
            return { ok: true };
        }

        async function replayImageState(personId, dataUrl) {
            if (!serverAvailable || !writable) {
                if (dataUrl) imageSet.add(personId);
                else imageSet.delete(personId);
                imageVersions.set(personId, Date.now());
                return;
            }
            if (dataUrl) {
                const resp = await fetch('/api/upload-image', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ personId, dataUrl })
                });
                if (!resp.ok) throw new Error('Failed to restore avatar.');
                imageSet.add(personId);
            } else {
                const resp = await fetch('/api/delete-image', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ personId })
                });
                if (!resp.ok) throw new Error('Failed to revert avatar.');
                imageSet.delete(personId);
            }
            imageVersions.set(personId, Date.now());
            if (window.FamilyGraph && window.FamilyGraph.clearImageCache) {
                window.FamilyGraph.clearImageCache(personId);
            }
        }

        async function undo() {
            if (!undoStack.length) return null;
            const entry = undoStack.pop();
            redoStack.push({ db: clone(db), label: entry.label, imageOp: entry.imageOp });
            db = entry.db;
            if (entry.imageOp) {
                await replayImageState(entry.imageOp.personId, entry.imageOp.prevHad ? entry.imageOp.prevDataUrl : null).catch(() => {});
            }
            scheduleSave();
            emitChange('undo');
            return entry.label;
        }

        async function redo() {
            if (!redoStack.length) return null;
            const entry = redoStack.pop();
            undoStack.push({ db: clone(db), label: entry.label, imageOp: entry.imageOp });
            db = entry.db;
            if (entry.imageOp) {
                await replayImageState(entry.imageOp.personId, entry.imageOp.nextDataUrl).catch(() => {});
            }
            scheduleSave();
            emitChange('redo');
            return entry.label;
        }

        // --------------------------------------------------------------------
        // High-Level Editing Mutations
        // --------------------------------------------------------------------

        function updatePerson(personId, fields) {
            return applyMutation('Edit person', (draft) => {
                const p = draft.people[personId];
                if (!p) return { ok: false, error: 'Person not found.' };

                const lockedGender = getMarriagesOf(draft, personId).length > 0 || hasChildren(draft, personId);
                if (fields.gender !== undefined && fields.gender !== p.gender) {
                    if (lockedGender) {
                        return { ok: false, error: 'Cannot change gender while married or a parent.' };
                    }
                    if (!['M', 'F', null].includes(fields.gender)) {
                        return { ok: false, error: 'Invalid gender value.' };
                    }
                    p.gender = fields.gender;
                }

                if (fields.name !== undefined) p.name = String(fields.name).trim();
                if (fields.nickname !== undefined) p.nickname = String(fields.nickname).trim();
                if (fields.birthYear !== undefined) p.birthYear = String(fields.birthYear).trim();
                if (fields.note !== undefined) p.note = String(fields.note).trim();

                if (fields.links !== undefined) {
                    const cleanedLinks = normalizePersonLinks(fields.links);
                    if (cleanedLinks.length) p.links = cleanedLinks;
                    else delete p.links;
                }

                if (fields.expiryInput !== undefined) {
                    const exp = String(fields.expiryInput).trim();
                    if (!exp) {
                        p.deceased = false;
                        p.deathYear = '';
                    } else if (exp.toUpperCase() === 'X') {
                        p.deceased = true;
                        p.deathYear = '';
                    } else {
                        p.deceased = true;
                        p.deathYear = exp;
                    }
                }

                if (fields.branchLabel !== undefined) {
                    const br = draft.branches.find(b => b.rootId === personId);
                    if (br) {
                        const rawLabel = String(fields.branchLabel).trim();
                        br.label = rawLabel || suggestBranchLabel(p.name);
                    }
                }

                if (fields.marriageYears && typeof fields.marriageYears === 'object') {
                    for (const [mid, yr] of Object.entries(fields.marriageYears)) {
                        if (draft.marriages[mid] && (draft.marriages[mid].husbandId === personId || draft.marriages[mid].wifeId === personId)) {
                            draft.marriages[mid].year = String(yr || '').trim();
                        }
                    }
                }

                return { ok: true, personId };
            });
        }

        function setPlaceholderStatus(kind, targetId, rawText) {
            return applyMutation('Edit placeholder status', (draft) => {
                const cleaned = String(rawText || '').trim().slice(0, 10);
                if (kind === 'daughter') {
                    if (!draft.people[targetId]) return { ok: false, error: 'Person not found.' };
                    if (cleaned) draft.daughterStatus[targetId] = cleaned;
                    else delete draft.daughterStatus[targetId];
                } else if (kind === 'wife') {
                    const m = draft.marriages[targetId];
                    if (!m) return { ok: false, error: 'Marriage not found.' };
                    m.placeholderStatus = cleaned;
                } else {
                    return { ok: false, error: 'Invalid placeholder type.' };
                }
                return { ok: true };
            });
        }

        function addStandalonePerson(pinnedGen = 0, existingGenMap = null) {
            return applyMutation('Add person', (draft) => {
                const id = createAnonymousPerson(draft, null);
                // If placing before current first generation (negative), shift existing pinned gens up
                let targetGen = Number.isFinite(pinnedGen) ? Math.round(pinnedGen) : 0;
                if (targetGen < 0) {
                    const shift = -targetGen;
                    for (const br of draft.branches) {
                        if (Number.isFinite(br.pinnedGen)) {
                            br.pinnedGen += shift;
                        } else if (existingGenMap && existingGenMap.has(br.rootId)) {
                            br.pinnedGen = existingGenMap.get(br.rootId) + shift;
                        }
                    }
                    targetGen = 0;
                }
                draft.branches.push({
                    id: `b_${id}`,
                    rootId: id,
                    label: 'New Branch',
                    pinnedGen: targetGen
                });
                return { ok: true, personId: id };
            });
        }

        function moveUnlinkedPersonToGen(personId, targetGen, existingGenMap = null) {
            return applyMutation('Move generation', (draft) => {
                if (!draft.people[personId] || !isUnlinked(draft, personId)) {
                    return { ok: false, error: 'Only unlinked people can move across generation columns.' };
                }
                let br = draft.branches.find(b => b.rootId === personId);
                if (!br) {
                    br = { id: `b_${personId}`, rootId: personId, label: suggestBranchLabel(draft.people[personId].name), pinnedGen: null };
                    draft.branches.push(br);
                }
                let nextGen = Math.round(targetGen);
                if (nextGen < 0) {
                    const shift = -nextGen;
                    for (const other of draft.branches) {
                        if (other.rootId === personId) continue;
                        if (Number.isFinite(other.pinnedGen)) {
                            other.pinnedGen += shift;
                        } else if (existingGenMap && existingGenMap.has(other.rootId)) {
                            other.pinnedGen = existingGenMap.get(other.rootId) + shift;
                        }
                    }
                    nextGen = 0;
                }
                br.pinnedGen = nextGen;
                return { ok: true, personId };
            });
        }

        function reorderSiblings(marriageId, childId, insertSlot) {
            return applyMutation('Reorder siblings', (draft) => {
                const m = draft.marriages[marriageId];
                if (!m || !Array.isArray(m.children)) return { ok: false, error: 'Parent marriage not found.' };
                const oldIdx = m.children.indexOf(childId);
                if (oldIdx === -1) return { ok: false, error: 'Child not found in this mother line.' };
                let targetIdx = Math.max(0, Math.min(m.children.length, insertSlot));
                if (oldIdx < targetIdx) targetIdx -= 1;
                targetIdx = Math.max(0, Math.min(m.children.length - 1, targetIdx));
                if (targetIdx === oldIdx) return { ok: false, error: 'Unchanged' };
                m.children.splice(oldIdx, 1);
                m.children.splice(targetIdx, 0, childId);
                return { ok: true };
            });
        }

        function reorderWives(husbandId, marriageId, insertSlot) {
            return applyMutation('Reorder wives', (draft) => {
                const list = getHusbandMarriages(draft, husbandId);
                const oldIdx = list.indexOf(marriageId);
                if (oldIdx === -1) return { ok: false, error: 'Marriage not found for husband.' };
                let targetIdx = Math.max(0, Math.min(list.length, insertSlot));
                if (oldIdx < targetIdx) targetIdx -= 1;
                targetIdx = Math.max(0, Math.min(list.length - 1, targetIdx));
                if (targetIdx === oldIdx) return { ok: false, error: 'Unchanged' };
                list.splice(oldIdx, 1);
                list.splice(targetIdx, 0, marriageId);
                draft.husbandWifeOrder[husbandId] = list;
                return { ok: true };
            });
        }

        function reorderBranch(rootId, insertSlot) {
            return applyMutation('Reorder branch', (draft) => {
                const oldIdx = draft.branches.findIndex(b => b.rootId === rootId);
                if (oldIdx === -1) return { ok: false, error: 'Branch head not found.' };
                let targetIdx = Math.max(0, Math.min(draft.branches.length, insertSlot));
                if (oldIdx < targetIdx) targetIdx -= 1;
                targetIdx = Math.max(0, Math.min(draft.branches.length - 1, targetIdx));
                if (targetIdx === oldIdx) return { ok: false, error: 'Unchanged' };
                const [item] = draft.branches.splice(oldIdx, 1);
                draft.branches.splice(targetIdx, 0, item);
                return { ok: true };
            });
        }

        function setBranchOrder(orderedRootIds) {
            return applyMutation('Optimize branch order', (draft) => {
                if (!Array.isArray(orderedRootIds) || !orderedRootIds.length) {
                    return { ok: false, error: 'No branch order supplied.' };
                }
                const byRoot = new Map(draft.branches.map(b => [b.rootId, b]));
                const next = [];
                const seen = new Set();
                for (const rid of orderedRootIds) {
                    if (byRoot.has(rid) && !seen.has(rid)) {
                        next.push(byRoot.get(rid));
                        seen.add(rid);
                    }
                }
                for (const b of draft.branches) {
                    if (!seen.has(b.rootId)) next.push(b);
                }
                const unchanged = next.length === draft.branches.length &&
                    next.every((b, idx) => b.rootId === draft.branches[idx].rootId);
                if (unchanged) return { ok: false, error: 'Unchanged' };
                draft.branches = next;
                return { ok: true };
            });
        }

        function addNewParents(targetId) {
            const currentAvail = getParentSlotAvailability(db, targetId);
            if (!currentAvail.canAdd) {
                return { ok: false, error: currentAvail.reason || 'No parent slot available.' };
            }
            if (currentAvail.mode === 'father' || currentAvail.mode === 'mother') {
                return {
                    ok: true,
                    mode: currentAvail.mode,
                    slotPersonId: currentAvail.slotPersonId,
                    fatherId: currentAvail.fatherId,
                    motherId: currentAvail.motherId,
                    marriageId: currentAvail.marriageId
                };
            }

            return applyMutation('Add parents', (draft) => {
                const target = draft.people[targetId];
                if (!target) return { ok: false, error: 'Target person not found.' };

                const branchIdx = draft.branches.findIndex(b => b.rootId === targetId);
                const afterIdx = branchIdx === -1 ? findRootBranchIndex(draft, targetId) : -1;

                const fatherId = createAnonymousPerson(draft, 'M');
                const motherId = createAnonymousPerson(draft, 'F');
                const mid = ensureMarriage(draft, fatherId, motherId);
                if (!draft.marriages[mid].children.includes(targetId)) {
                    draft.marriages[mid].children.push(targetId);
                }

                if (branchIdx !== -1) {
                    const oldBranch = draft.branches[branchIdx];
                    draft.branches[branchIdx] = {
                        id: `b_${fatherId}`,
                        rootId: fatherId,
                        label: oldBranch.label || 'New Branch',
                        pinnedGen: Number.isFinite(oldBranch.pinnedGen) ? oldBranch.pinnedGen - 1 : null
                    };
                } else {
                    insertBranchAfter(draft, afterIdx, fatherId, 'New Branch', null);
                }

                return { ok: true, mode: 'both', fatherId, motherId, marriageId: mid };
            });
        }

        function connectParentChild(childIdOrNew, primaryParentId, otherParentChoice, parentGen = 0) {
            return applyMutation('Connect parent/child', (draft) => {
                const primary = draft.people[primaryParentId];
                if (!primary) return { ok: false, error: 'Parent not found.' };
                if (!primary.gender) return { ok: false, error: 'Cannot add people without known gender as parents.' };

                let childId = childIdOrNew;
                if (childId === '__NEW__') {
                    childId = createAnonymousPerson(draft, null);
                } else {
                    if (!draft.people[childId]) return { ok: false, error: 'Child not found.' };
                    if (childId === primaryParentId) return { ok: false, error: 'Cannot connect a person to themselves.' };
                    if (isAncestor(draft, childId, primaryParentId)) {
                        return { ok: false, error: 'Cannot create a circular parent-child relationship.' };
                    }
                    // Cannot be spouse of primary parent
                    if (getMarriagesOf(draft, primaryParentId).some(mid => {
                        const m = draft.marriages[mid];
                        return m.husbandId === childId || m.wifeId === childId;
                    })) {
                        return { ok: false, error: 'Spouses cannot be parent and child.' };
                    }
                }

                let otherId = otherParentChoice;
                const otherGender = primary.gender === 'M' ? 'F' : 'M';
                if (!otherId || otherId === '__NEW__') {
                    const primaryAlreadyAnchored = !!getParentMarriageId(draft, primaryParentId) || getMarriagesOf(draft, primaryParentId).length > 0;
                    otherId = createAnonymousPerson(draft, otherGender);
                    if (otherGender === 'M') {
                        // Auto-created husband is a branch head in the wife's generation column.
                        // If the wife is already anchored to parents/previous spouse, leave pinnedGen null
                        // so the graph solver keeps husband and wife locked to the same generation dynamically.
                        const afterIdx = findRootBranchIndex(draft, primaryParentId);
                        insertBranchAfter(draft, afterIdx, otherId, 'New Branch', primaryAlreadyAnchored ? null : parentGen);
                    }
                } else {
                    if (!draft.people[otherId]) return { ok: false, error: 'Other parent not found.' };
                    if (otherId === childId) return { ok: false, error: 'Person cannot be their own parent.' };
                    if (isAncestor(draft, childId, otherId)) {
                        return { ok: false, error: 'Cannot create a circular parent-child relationship.' };
                    }
                }

                const hid = primary.gender === 'M' ? primaryParentId : otherId;
                const wid = primary.gender === 'F' ? primaryParentId : otherId;
                const mid = ensureMarriage(draft, hid, wid);

                // Detach from old parent marriage if different
                const oldMid = getParentMarriageId(draft, childId);
                if (oldMid && oldMid !== mid) {
                    removeChildFromMarriage(draft, childId);
                    delete draft.daughterStatus[childId];
                }
                if (!draft.marriages[mid].children.includes(childId)) {
                    draft.marriages[mid].children.push(childId);
                }
                return { ok: true, childId, marriageId: mid };
            });
        }

        function connectSpouses(personAId, personBIdOrNew, opts = {}) {
            return applyMutation('Add spouse', (draft) => {
                const a = draft.people[personAId];
                if (!a) return { ok: false, error: 'Target person not found.' };

                if (personBIdOrNew === '__NEW__') {
                    if (!a.gender) {
                        return { ok: false, error: 'Set gender before adding a spouse.' };
                    }
                    if (a.gender === 'M') {
                        const wifeId = createAnonymousPerson(draft, 'F');
                        const mid = ensureMarriage(draft, a.id, wifeId);
                        return { ok: true, marriageId: mid, spouseId: wifeId };
                    }

                    // Adding a new anonymous husband to a woman.
                    const anchorBranchIdx = findRootBranchIndex(draft, a.id);
                    const hadPreviousMarriages = getWifeMarriages(draft, a.id).length >= 1;
                    const husbandId = createAnonymousPerson(draft, 'M');
                    const placement = opts && opts.husbandBranchPlacement === 'above' ? 'above' : 'below';
                    const branchEntry = {
                        id: `b_${husbandId}`,
                        rootId: husbandId,
                        label: 'New Branch',
                        pinnedGen: null
                    };
                    if (anchorBranchIdx !== -1) {
                        const insertIdx = placement === 'above' ? anchorBranchIdx : anchorBranchIdx + 1;
                        draft.branches.splice(insertIdx, 0, branchEntry);
                    } else {
                        draft.branches.push(branchEntry);
                    }

                    const mid = ensureMarriage(draft, husbandId, a.id);
                    if (hadPreviousMarriages) {
                        const wOrder = draft.wifeMarriageOrder[a.id];
                        const curIdx = wOrder.indexOf(mid);
                        if (curIdx !== -1 && wOrder.length >= 2) {
                            wOrder.splice(curIdx, 1);
                            wOrder.splice(wOrder.length - 1, 0, mid);
                        }
                    }
                    return { ok: true, marriageId: mid, spouseId: husbandId };
                }

                const b = draft.people[personBIdOrNew];
                if (!b) return { ok: false, error: 'Dragged person not found.' };
                if (a.id === b.id) return { ok: false, error: 'Cannot marry a person to themselves.' };
                if (!a.gender && !b.gender) {
                    return { ok: false, error: 'Cannot marry two people whose genders are both unknown.' };
                }
                if (a.gender && b.gender && a.gender === b.gender) {
                    return { ok: false, error: 'Only heterosexual marriages are supported in this tree.' };
                }
                if (isAncestor(draft, a.id, b.id) || isAncestor(draft, b.id, a.id)) {
                    return { ok: false, error: 'Cannot marry direct ancestors and descendants.' };
                }
                const already = Object.values(draft.marriages).find(
                    m => (m.husbandId === a.id && m.wifeId === b.id) || (m.husbandId === b.id && m.wifeId === a.id)
                );
                if (already) {
                    return { ok: false, error: 'These two people are already connected as spouses.' };
                }

                if (!a.gender && b.gender) a.gender = b.gender === 'M' ? 'F' : 'M';
                if (!b.gender && a.gender) b.gender = a.gender === 'M' ? 'F' : 'M';

                const hid = a.gender === 'M' ? a.id : b.id;
                const wid = a.gender === 'F' ? a.id : b.id;
                const hadPreviousMarriages = getWifeMarriages(draft, wid).length >= 1;
                const mid = ensureMarriage(draft, hid, wid);
                if (hadPreviousMarriages) {
                    const wOrder = draft.wifeMarriageOrder[wid];
                    const curIdx = wOrder.indexOf(mid);
                    if (curIdx !== -1 && wOrder.length >= 2) {
                        wOrder.splice(curIdx, 1);
                        wOrder.splice(wOrder.length - 1, 0, mid);
                    }
                }
                return { ok: true, marriageId: mid, spouseId: b.id };
            });
        }

        function deleteDaughterPlaceholder(personId) {
            return applyMutation('Remove daughter parent link', (draft) => {
                const pmId = getParentMarriageId(draft, personId);
                if (!pmId) return { ok: false, error: 'No parent link found.' };
                removeChildFromMarriage(draft, personId);
                delete draft.daughterStatus[personId];
                return { ok: true };
            });
        }

        function deleteChildLink(childId, currentGen = 0) {
            return applyMutation('Delete parent-child link', (draft) => {
                const pmId = getParentMarriageId(draft, childId);
                if (!pmId) return { ok: false, error: 'Parent-child link not found.' };
                const afterIdx = findRootBranchIndex(draft, draft.marriages[pmId].husbandId);
                removeChildFromMarriage(draft, childId);
                delete draft.daughterStatus[childId];
                if (isUnlinked(draft, childId) || (draft.people[childId].gender === 'M' && !getParentMarriageId(draft, childId))) {
                    if (!draft.branches.some(b => b.rootId === childId)) {
                        insertBranchAfter(
                            draft,
                            afterIdx,
                            childId,
                            suggestBranchLabel(draft.people[childId].name),
                            currentGen
                        );
                    }
                }
                return { ok: true };
            });
        }

        function deleteMarriage(marriageId, husbandGen = 0) {
            return applyMutation('Delete spouse link', (draft) => {
                const m = draft.marriages[marriageId];
                if (!m) return { ok: false, error: 'Marriage not found.' };
                if ((m.children || []).length > 0) {
                    return { ok: false, error: 'Cannot delete this spouse link while they have children together. Delete the child links first.' };
                }

                const hid = m.husbandId;
                const wid = m.wifeId;
                const wHist = getWifeMarriages(draft, wid);
                const isRemarriedPlaceholder = wHist[wHist.length - 1] !== marriageId;

                if (isRemarriedPlaceholder) {
                    removeMarriageRecord(draft, marriageId);
                    return { ok: true };
                }

                // Last/real wife slot
                if (wHist.length >= 2) {
                    removeMarriageRecord(draft, marriageId);
                    return { ok: true };
                }
                if (getParentMarriageId(draft, wid)) {
                    removeMarriageRecord(draft, marriageId);
                    delete draft.daughterStatus[wid];
                    return { ok: true };
                }

                // Wife has neither previous husbands nor parents
                if (isAnonymousPerson(draft.people[hid]) && isBranchHead(draft, hid)) {
                    return {
                        ok: false,
                        error: "Can't delete the branch head unless the woman has a parent or other husband to cling to."
                    };
                }

                const afterIdx = draft.branches.findIndex(b => b.rootId === hid);
                removeMarriageRecord(draft, marriageId);
                const newHid = createAnonymousPerson(draft, 'M');
                insertBranchAfter(draft, afterIdx >= 0 ? afterIdx : draft.branches.length - 1, newHid, 'New Branch', husbandGen);
                ensureMarriage(draft, newHid, wid);
                return { ok: true, newHusbandId: newHid };
            });
        }

        function deletePerson(personId, personGen = 0) {
            return applyMutation('Delete person', (draft) => {
                const p = draft.people[personId];
                if (!p) return { ok: false, error: 'Person not found.' };
                if (hasChildren(draft, personId)) {
                    return { ok: false, error: 'Parents cannot be deleted while they have children.' };
                }

                if (p.gender === 'M') {
                    const mids = getHusbandMarriages(draft, personId);
                    const clinglessWives = [];
                    for (const mid of mids) {
                        const m = draft.marriages[mid];
                        const wid = m.wifeId;
                        const wHist = getWifeMarriages(draft, wid);
                        const isLast = wHist[wHist.length - 1] === mid;
                        if (!isLast) continue; // placeholder only
                        if (wHist.length >= 2) continue; // moves to previous husband
                        if (getParentMarriageId(draft, wid)) continue; // moves back to parents
                        clinglessWives.push(wid);
                    }

                    if (clinglessWives.length > 0 && isAnonymousPerson(p) && isBranchHead(draft, personId)) {
                        return {
                            ok: false,
                            error: "Can't delete the branch head unless the woman has a parent or other husband to cling to."
                        };
                    }

                    const afterIdx = draft.branches.findIndex(b => b.rootId === personId);
                    // Remove all marriages involving this husband
                    for (const mid of mids) {
                        const wid = draft.marriages[mid].wifeId;
                        removeMarriageRecord(draft, mid);
                        if (!getWifeMarriages(draft, wid).length) {
                            delete draft.daughterStatus[wid];
                        }
                    }

                    if (clinglessWives.length > 0) {
                        const newHid = createAnonymousPerson(draft, 'M');
                        insertBranchAfter(
                            draft,
                            afterIdx >= 0 ? afterIdx : draft.branches.length - 1,
                            newHid,
                            'New Branch',
                            personGen
                        );
                        for (const wid of clinglessWives) {
                            ensureMarriage(draft, newHid, wid);
                        }
                    }
                } else if (p.gender === 'F') {
                    const mids = getWifeMarriages(draft, personId);
                    for (const mid of mids) {
                        removeMarriageRecord(draft, mid);
                    }
                    delete draft.daughterStatus[personId];
                }

                removeChildFromMarriage(draft, personId);
                draft.branches = draft.branches.filter(b => b.rootId !== personId);
                delete draft.people[personId];
                return { ok: true };
            });
        }

        return {
            getDb: () => db,
            getImageUrl,
            hasImage: (personId) => imageSet.has(personId),
            isServerWritable: () => serverAvailable && writable,
            isServerAvailable: () => serverAvailable,
            canUndo: () => undoStack.length > 0,
            canRedo: () => redoStack.length > 0,
            undoCount: () => undoStack.length,
            redoCount: () => redoStack.length,
            undo,
            redo,
            flushSaves,
            updatePerson,
            applyImageChange,
            setPlaceholderStatus,
            addStandalonePerson,
            moveUnlinkedPersonToGen,
            reorderSiblings,
            reorderWives,
            reorderBranch,
            setBranchOrder,
            addNewParents,
            connectParentChild,
            connectSpouses,
            deleteDaughterPlaceholder,
            deleteChildLink,
            deleteMarriage,
            deletePerson,
            getParentSlotAvailability: (targetId) => getParentSlotAvailability(db, targetId),
            getOtherParentCandidates: (opts2) => getOtherParentCandidates(db, opts2),
            getParentMarriageId: (pid) => getParentMarriageId(db, pid),
            getHusbandMarriages: (hid) => getHusbandMarriages(db, hid),
            getWifeMarriages: (wid) => getWifeMarriages(db, wid),
            getMarriagesOf: (pid) => getMarriagesOf(db, pid),
            hasChildren: (pid) => hasChildren(db, pid),
            isBranchHead: (pid) => isBranchHead(db, pid),
            isUnlinked: (pid) => isUnlinked(db, pid),
            isAncestor: (a, b) => isAncestor(db, a, b),
            isAnonymousPerson: (p) => isAnonymousPerson(typeof p === 'string' ? db.people[p] : p),
            suggestBranchLabel
        };
    }

    return {
        create,
        isAnonymousPerson,
        suggestBranchLabel,
        normalizeLinkUrl,
        detectLinkLabel,
        normalizePersonLinks,
        processImageToJpegDataUrl
    };
})();
