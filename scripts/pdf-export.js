/* ============================================================================
 * FamilyTree v2 — Direct Vector-Resolution PDF Exporter (Zero Dependencies)
 * Renders the full tree or a compacted highlighted subgraph onto an offscreen
 * high-DPI Canvas (exact tree height, ZERO top/bottom clipping, 100% full width
 * single continuous page), wraps the JPEG stream in a valid PDF 1.4 binary,
 * and triggers an immediate .pdf download.
 * ============================================================================ */

window.FamilyPdfExport = (function() {
    'use strict';

    const MAX_CANVAS_DIM = 14000;
    const MAX_CANVAS_PIXELS = 65000000;
    const DEFAULT_DPR = 1.5;
    const FOOTER_H = 44;

    function getThemePalette() {
        const cs = getComputedStyle(document.documentElement);
        const v = (name, fallback) => (cs.getPropertyValue(name) || '').trim() || fallback;
        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        return {
            isLight,
            bgCanvas: v('--bg-canvas', isLight ? '#e5ecef' : '#20201e'),
            bgDot: v('--bg-dot', isLight ? 'rgba(45,58,64,0.11)' : 'rgba(255,240,200,0.08)'),
            bgLane: v('--bg-lane', isLight ? 'rgba(255,255,255,0.34)' : 'rgba(255,245,215,0.022)'),
            bgSurface: v('--bg-surface', isLight ? 'rgba(248,251,252,0.92)' : 'rgba(30,30,27,0.92)'),
            bgSurfaceSolid: v('--bg-surface-solid', isLight ? '#f7fafb' : '#232320'),
            borderSubtle: v('--border-subtle', isLight ? 'rgba(34,48,56,0.12)' : 'rgba(255,240,205,0.12)'),
            borderStrong: v('--border-strong', isLight ? 'rgba(34,48,56,0.24)' : 'rgba(255,240,205,0.24)'),
            male: v('--color-male', isLight ? '#3b74ba' : '#6698d3'),
            female: v('--color-female', isLight ? '#9f3db8' : '#c565dd'),
            unknown: v('--color-unknown', isLight ? '#b87b1e' : '#cf9033'),
            focus: v('--color-focus', isLight ? '#d9b800' : '#ffdd00'),
            spouse: v('--color-spouse', isLight ? '#d32f2f' : '#ef5350'),
            remarried: v('--color-remarried', isLight ? '#8c1c1c' : '#b53232'),
            cardBg: v('--card-bg', isLight ? '#f6f3ec' : '#262622'),
            cardBgMale: v('--card-bg-male', isLight ? '#eff6ff' : '#1d2733'),
            cardBgFemale: v('--card-bg-female', isLight ? '#faf0fc' : '#2d1f32'),
            cardBgUnknown: v('--card-bg-unknown', isLight ? '#fcf5e8' : '#312718'),
            cardText: v('--card-text', isLight ? '#22292d' : '#f0ece0'),
            cardNick: v('--card-nick', isLight ? '#666c70' : '#a3a095'),
            cardMeta: v('--card-meta', isLight ? '#5a422b' : '#c5b693'),
            cardLate: v('--card-late', isLight ? '#8b2e2e' : '#e1a288'),
            textPrimary: v('--text-primary', isLight ? '#222c30' : '#eae6da'),
            textSecondary: v('--text-secondary', isLight ? '#4e5a5f' : '#b0ab9d'),
            textMuted: v('--text-muted', isLight ? '#6f7c82' : '#827d71'),
            accent: v('--accent', isLight ? '#c9a200' : '#ffdd00'),
            font: v('--font-sans', '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif')
        };
    }

    function roundedRectPath(ctx, x, y, w, h, r) {
        const rr = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + rr, y);
        ctx.arcTo(x + w, y, x + w, y + h, rr);
        ctx.arcTo(x + w, y + h, x, y + h, rr);
        ctx.arcTo(x, y + h, x, y, rr);
        ctx.arcTo(x, y, x + w, y, rr);
        ctx.closePath();
    }

    function truncateText(ctx, text, maxW) {
        if (!text) return '';
        if (ctx.measureText(text).width <= maxW) return text;
        let lo = 0;
        let hi = text.length;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid;
            else hi = mid - 1;
        }
        return lo > 0 ? text.slice(0, lo) + '…' : '…';
    }

    function wrapText(ctx, text, maxW, maxLines) {
        const cleaned = String(text || '').trim();
        if (!cleaned || maxLines <= 1) return cleaned ? [truncateText(ctx, cleaned, maxW)] : [];
        if (ctx.measureText(cleaned).width <= maxW) return [cleaned];

        const words = cleaned.split(/\s+/);
        const out = [];
        let line = '';
        for (let i = 0; i < words.length; i++) {
            const word = words[i];
            const candidate = line ? `${line} ${word}` : word;
            if (ctx.measureText(candidate).width <= maxW) {
                line = candidate;
            } else {
                if (out.length === maxLines - 1) {
                    const rest = (line ? `${line} ` : '') + words.slice(i).join(' ');
                    out.push(truncateText(ctx, rest, maxW));
                    return out;
                }
                if (line) {
                    out.push(line);
                    line = word;
                } else {
                    out.push(truncateText(ctx, word, maxW));
                    line = '';
                }
            }
        }
        if (line) {
            if (out.length < maxLines) out.push(truncateText(ctx, line, maxW));
            else out[maxLines - 1] = truncateText(ctx, `${out[maxLines - 1]} ${line}`, maxW);
        }
        return out;
    }

    function drawEdge(ctx, edge, color, highlightKind) {
        const { sx, sy, ex, ey, kind, dashed } = edge;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineCap = 'round';
        ctx.lineWidth = highlightKind ? 3 : (kind === 'spouse' ? 2.4 : (kind === 'remarried-chain' ? 2.1 : 2.2));
        ctx.globalAlpha = highlightKind ? 1 : 0.78;
        if (dashed) ctx.setLineDash([6, 4]);

        if (highlightKind === 'yellow' || highlightKind === 'path') {
            ctx.shadowColor = '#ffdd00';
            ctx.shadowBlur = 6;
        } else if (highlightKind === 'red') {
            ctx.shadowColor = 'rgba(239, 83, 80, 0.92)';
            ctx.shadowBlur = 6;
        }

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        if (kind === 'spouse') {
            if (Math.abs(ey - sy) < 2) {
                ctx.lineTo(ex, ey);
            } else {
                const dx = Math.max(18, Math.abs(ex - sx) * 0.55);
                ctx.bezierCurveTo(sx + dx, sy, ex - dx, ey, ex, ey);
            }
        } else if (kind === 'remarried-chain') {
            const dy = Math.abs(ey - sy);
            const bow = Math.min(82, Math.max(22, dy * 0.2));
            const ctrlX = Math.min(sx, ex) - bow;
            ctx.bezierCurveTo(ctrlX, sy, ctrlX, ey, ex, ey);
        } else if (kind === 'daughter-transition') {
            const dx = Math.abs(ex - sx);
            const ctrl = Math.max(38, Math.min(130, dx * 0.48));
            if (ex >= sx) {
                ctx.bezierCurveTo(sx + ctrl, sy, ex - ctrl, ey, ex, ey);
            } else {
                const lift = sy < ey ? -44 : 44;
                ctx.bezierCurveTo(sx + 56, sy + lift, ex - 56, ey + lift, ex, ey);
            }
        } else {
            const dx = Math.max(28, ex - sx);
            const ctrl = dx * 0.52;
            ctx.bezierCurveTo(sx + ctrl, sy, ex - ctrl, ey, ex, ey);
        }
        ctx.stroke();

        // Port dots
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;
        ctx.fillStyle = color;
        ctx.globalAlpha = highlightKind ? 1 : 0.88;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
        ctx.arc(ex, ey, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    function drawDeceasedHalo(ctx, x, y) {
        // Matches .tree-block.is-deceased::before (top: -8px, left: -10px, 30x11, rotate -16deg)
        ctx.save();
        const cx = x - 10 + 15;
        const cy = y - 8 + 5.5;
        ctx.translate(cx, cy);
        ctx.rotate((-16 * Math.PI) / 180);
        ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
        ctx.shadowBlur = 3;
        ctx.shadowOffsetY = 1;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.ellipse(0, 0, 15, 5.5, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    function drawCountBadge(ctx, cx, cy, count, isSpouse, spouseColor) {
        const text = String(count);
        ctx.save();
        ctx.font = '700 7.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        const tw = ctx.measureText(text).width;
        const w = Math.max(12, tw + 5);
        const h = 12;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
        ctx.shadowBlur = 2;
        ctx.shadowOffsetY = 1;
        roundedRectPath(ctx, cx - w / 2, cy - h / 2, w, h, 6);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.lineWidth = 1;
        ctx.strokeStyle = isSpouse ? spouseColor : '#000000';
        ctx.stroke();

        ctx.fillStyle = isSpouse ? spouseColor : '#000000';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, cx, cy + 0.3);
        ctx.restore();
    }

    function preloadImages(graph) {
        const loaded = new Map();
        const urls = new Set();
        graph.vnodes.forEach(node => {
            if (node.kind === 'person' && node.person && node.person.image) {
                urls.add(node.person.image);
            }
        });
        if (!urls.size) return Promise.resolve(loaded);

        const tasks = Array.from(urls).map(url => new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                loaded.set(url, img);
                resolve();
            };
            img.onerror = () => resolve();
            img.src = url;
        }));
        return Promise.race([
            Promise.all(tasks).then(() => loaded),
            new Promise((resolve) => setTimeout(() => resolve(loaded), 3500))
        ]);
    }

    function drawFooter(ctx, palette, worldW, y, footerH, total, anon, summaryText) {
        ctx.save();
        ctx.fillStyle = palette.bgSurfaceSolid;
        ctx.fillRect(0, y, worldW, footerH);
        ctx.strokeStyle = palette.borderStrong;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(worldW, y + 0.5);
        ctx.stroke();

        const fontSize = Math.max(11, Math.min(18, worldW * 0.009));
        let legendTop = y;
        let legendH = footerH;

        if (summaryText) {
            const summaryH = Math.round(fontSize * 1.9);
            ctx.font = `600 ${Math.max(10.5, fontSize * 0.96)}px ${palette.font}`;
            ctx.fillStyle = palette.textPrimary;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(summaryText, 20, y + summaryH / 2 + 1);
            legendTop = y + summaryH;
            legendH = footerH - summaryH;
        }

        ctx.font = `560 ${fontSize}px ${palette.font}`;
        ctx.textBaseline = 'middle';
        const cy = legendTop + legendH / 2;
        let x = 20;

        const items = [
            { label: 'Son', color: palette.male, dashed: false },
            { label: 'Daughter', color: palette.female, dashed: false },
            { label: 'Unknown', color: palette.unknown, dashed: false },
            { label: 'Spouse', color: palette.spouse, dashed: false },
            { label: 'Moved / Remarried', color: palette.female, dashed: true }
        ];

        const swatchW = Math.max(16, fontSize * 1.3);
        const swatchH = Math.max(3, fontSize * 0.24);
        const itemGap = Math.max(16, fontSize * 1.4);

        items.forEach(it => {
            ctx.save();
            ctx.strokeStyle = it.color;
            ctx.lineWidth = swatchH;
            ctx.lineCap = 'round';
            if (it.dashed) ctx.setLineDash([swatchW * 0.28, swatchW * 0.22]);
            ctx.beginPath();
            ctx.moveTo(x, cy);
            ctx.lineTo(x + swatchW, cy);
            ctx.stroke();
            ctx.restore();

            x += swatchW + 7;
            ctx.fillStyle = palette.textSecondary;
            ctx.textAlign = 'left';
            ctx.fillText(it.label, x, cy + 0.5);
            x += ctx.measureText(it.label).width + itemGap;
        });

        // Right-aligned total people / anonymous count
        const totalStr = String(total);
        const sepStr = ' / ';
        const anonStr = String(anon);
        ctx.font = `650 ${fontSize}px ${palette.font}`;
        ctx.textAlign = 'right';
        let rx = worldW - 20;
        ctx.fillStyle = palette.textMuted;
        ctx.fillText(anonStr, rx, cy + 0.5);
        rx -= ctx.measureText(anonStr).width;
        ctx.fillText(sepStr, rx, cy + 0.5);
        rx -= ctx.measureText(sepStr).width;
        ctx.fillStyle = palette.textPrimary;
        ctx.fillText(totalStr, rx, cy + 0.5);

        ctx.restore();
    }

    function buildPdfFromJpeg(jpegBytes, imgW, imgH) {
        // Full-width A4 landscape baseline (842 pt wide); height scales dynamically
        // so the entire tree fits cleanly on ONE continuous page with zero clipping.
        let pageW = 842;
        let pageH = pageW * (imgH / imgW);
        if (pageH > 14000) {
            const k = 14000 / pageH;
            pageH = 14000;
            pageW = pageW * k;
        }
        const pw = pageW.toFixed(2);
        const ph = pageH.toFixed(2);

        const enc = new TextEncoder();
        const chunks = [];
        const offsets = [0];
        let byteLen = 0;

        const pushStr = (s) => {
            const b = enc.encode(s);
            chunks.push(b);
            byteLen += b.length;
        };
        const pushBytes = (b) => {
            chunks.push(b);
            byteLen += b.length;
        };

        pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

        // Obj 1: Catalog
        offsets.push(byteLen);
        pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

        // Obj 2: Pages
        offsets.push(byteLen);
        pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

        // Obj 3: Page
        offsets.push(byteLen);
        pushStr(
            `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] ` +
            `/Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>\nendobj\n`
        );

        // Obj 4: Content stream
        const stream = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q\n`;
        offsets.push(byteLen);
        pushStr(`4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`);

        // Obj 5: JPEG Image XObject
        offsets.push(byteLen);
        pushStr(
            `5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
            `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
        );
        pushBytes(jpegBytes);
        pushStr('\nendstream\nendobj\n');

        // XRef table
        const xrefOffset = byteLen;
        pushStr(`xref\n0 ${offsets.length}\n`);
        pushStr('0000000000 65535 f \n');
        for (let i = 1; i < offsets.length; i++) {
            pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
        }
        pushStr(
            `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\n` +
            `startxref\n${xrefOffset}\n%%EOF\n`
        );

        return new Blob(chunks, { type: 'application/pdf' });
    }

    async function exportGraphToPdf(targetGraph, highlightSpec, filename = 'family-tree.pdf') {
        const FG = window.FamilyGraph;
        const palette = getThemePalette();
        const worldW = Math.max(320, Math.ceil(targetGraph.worldWidth));
        const worldH = Math.max(180, Math.ceil(targetGraph.worldHeight));
        const personSummaryText = (highlightSpec && highlightSpec.personSummaryText) || '';
        const footerH = personSummaryText ? FOOTER_H + 26 : FOOTER_H;
        const totalH = worldH + footerH;

        let dpr = DEFAULT_DPR;
        if (worldW * dpr > MAX_CANVAS_DIM) dpr = MAX_CANVAS_DIM / worldW;
        if (totalH * dpr > MAX_CANVAS_DIM) dpr = Math.min(dpr, MAX_CANVAS_DIM / totalH);
        if (worldW * totalH * dpr * dpr > MAX_CANVAS_PIXELS) {
            dpr = Math.min(dpr, Math.sqrt(MAX_CANVAS_PIXELS / (worldW * totalH)));
        }
        dpr = Math.max(0.5, dpr);

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(worldW * dpr));
        canvas.height = Math.max(1, Math.round(totalH * dpr));
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('Could not initialize canvas for PDF export.');

        const imgMap = await preloadImages(targetGraph);

        ctx.scale(dpr, dpr);

        // 1. Background + subtle dot grid
        ctx.fillStyle = palette.bgCanvas;
        ctx.fillRect(0, 0, worldW, totalH);
        ctx.fillStyle = palette.bgDot;
        for (let gy = 12; gy < worldH; gy += 24) {
            for (let gx = 12; gx < worldW; gx += 24) {
                ctx.fillRect(gx - 0.6, gy - 0.6, 1.4, 1.4);
            }
        }

        // 2. Generation lanes + headers
        targetGraph.lanes.forEach((lane, idx) => {
            ctx.save();
            ctx.globalAlpha = idx % 2 === 1 ? 0.15 : 0.85;
            roundedRectPath(ctx, lane.x, 0, lane.width, worldH, 14);
            ctx.fillStyle = palette.bgLane;
            ctx.fill();
            ctx.restore();

            ctx.save();
            ctx.font = `650 11px ${palette.font}`;
            ctx.fillStyle = palette.textMuted;
            ctx.globalAlpha = 0.82;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(lane.label.toUpperCase(), lane.x + lane.width / 2, 14);
            ctx.restore();
        });

        // Branch tags
        targetGraph.branchMarkers.forEach(marker => {
            ctx.save();
            ctx.font = `650 9.5px ${palette.font}`;
            const label = marker.label.toUpperCase();
            const tw = ctx.measureText(label).width;
            const pw = tw + 24;
            const ph = 15;
            const px = marker.x;
            const py = marker.y - ph - 4;
            roundedRectPath(ctx, px, py, pw, ph, ph / 2);
            ctx.fillStyle = palette.bgSurface;
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = palette.borderSubtle;
            ctx.stroke();

            ctx.fillStyle = palette.accent;
            ctx.beginPath();
            ctx.arc(px + 9.5, py + ph / 2, 2.5, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = palette.textSecondary;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, px + 16, py + ph / 2 + 0.4);
            ctx.restore();
        });

        // 3. Connection edges (normal first, then red, then yellow on top)
        const edgeColor = (key) => palette[key] || palette.unknown;
        const getEdgeHighlight = (edgeId) => {
            if (!highlightSpec) return null;
            if (highlightSpec.mode === 'person') {
                if (highlightSpec.yellowEdges.has(edgeId)) return 'yellow';
                if (highlightSpec.redEdges.has(edgeId)) return 'red';
                return null;
            }
            if (highlightSpec.mode === 'path') {
                return null;
            }
            return null;
        };

        const normalEdges = [];
        const redEdges = [];
        const topEdges = [];
        targetGraph.edges.forEach(edge => {
            const h = getEdgeHighlight(edge.id);
            if (h === 'yellow' || h === 'path') topEdges.push([edge, h]);
            else if (h === 'red') redEdges.push([edge, h]);
            else normalEdges.push([edge, null]);
        });
        [...normalEdges, ...redEdges, ...topEdges].forEach(([edge, h]) => {
            drawEdge(ctx, edge, edgeColor(edge.colorKey), h);
        });

        // Precompute exit/entrance count badges
        const childExitCounts = new Map();
        const wifeExitCounts = new Map();
        const husbandCountByWife = new Map();
        targetGraph.edges.forEach(edge => {
            if (edge.kind === 'child') {
                childExitCounts.set(edge.fromV, (childExitCounts.get(edge.fromV) || 0) + 1);
            } else if (edge.kind === 'spouse') {
                wifeExitCounts.set(edge.fromV, (wifeExitCounts.get(edge.fromV) || 0) + 1);
                if (edge.wifeId) {
                    const prev = husbandCountByWife.get(edge.wifeId);
                    if (prev) {
                        prev.husbandIds.add(edge.husbandId);
                        prev.wifeVNodes.add(edge.toV);
                    } else {
                        husbandCountByWife.set(edge.wifeId, {
                            husbandIds: new Set([edge.husbandId]),
                            wifeVNodes: new Set([edge.toV])
                        });
                    }
                }
            }
        });
        const wifeEntranceHusbandCount = new Map();
        husbandCountByWife.forEach(info => {
            if (info.husbandIds.size >= 2) {
                info.wifeVNodes.forEach(vId => wifeEntranceHusbandCount.set(vId, info.husbandIds.size));
            }
        });

        // 4. Blocks
        targetGraph.vnodes.forEach(node => {
            const p = node.person;
            const { x, y, w, h } = node;
            const gKey = FG.genderClass(p.gender);
            const gColor = palette[gKey] || palette.unknown;
            const isMarriedWife = node.subCol === 'right';
            const borderColor = isMarriedWife ? palette.spouse : gColor;

            let isFocus = false;
            let isYellow = false;
            let isRed = false;
            if (highlightSpec) {
                if (highlightSpec.mode === 'person') {
                    isFocus = highlightSpec.focusVNodes.has(node.id);
                    isYellow = highlightSpec.yellowNodes.has(node.id);
                    isRed = highlightSpec.redNodes.has(node.id);
                } else if (highlightSpec.mode === 'path') {
                    isFocus = highlightSpec.focusIds.has(node.personId);
                    isYellow = false;
                }
            }

            if (node.kind === 'daughter-ph' || node.kind === 'wife-ph') {
                const phColor = node.kind === 'daughter-ph' ? palette.female : palette.spouse;
                ctx.save();
                roundedRectPath(ctx, x, y, w, h, 10);
                ctx.strokeStyle = phColor;
                ctx.lineWidth = 2;
                ctx.setLineDash([5, 4]);
                ctx.stroke();
                ctx.setLineDash([]);

                if (node.kind === 'daughter-ph') {
                    const midY = y + h / 2;
                    const midX = x + w / 2;
                    ctx.strokeStyle = palette.female;
                    ctx.lineWidth = 2.2;
                    ctx.beginPath();
                    ctx.moveTo(x, midY);
                    ctx.lineTo(midX, midY);
                    ctx.stroke();
                    ctx.setLineDash([5, 4]);
                    ctx.beginPath();
                    ctx.moveTo(midX, midY);
                    ctx.lineTo(x + w, midY);
                    ctx.stroke();
                    ctx.setLineDash([]);
                }

                // Status label pill
                const lbl = node.placeholderText || '';
                ctx.font = `650 10px ${palette.font}`;
                const lText = truncateText(ctx, lbl, w - 28);
                const lw = ctx.measureText(lText).width + 14;
                const lh = 17;
                roundedRectPath(ctx, x + (w - lw) / 2, y + (h - lh) / 2, lw, lh, lh / 2);
                ctx.fillStyle = palette.bgCanvas;
                ctx.fill();
                ctx.strokeStyle = phColor;
                ctx.globalAlpha = 0.5;
                ctx.lineWidth = 1;
                ctx.stroke();
                ctx.globalAlpha = 1;
                ctx.fillStyle = phColor;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(lText, x + w / 2, y + h / 2 + 0.4);
                ctx.restore();
            } else if (p.isAnon) {
                ctx.save();
                if (isFocus) {
                    ctx.shadowColor = 'rgba(255, 221, 0, 0.72)';
                    ctx.shadowBlur = 18;
                } else if (isYellow) {
                    ctx.shadowColor = 'rgba(255, 221, 0, 0.55)';
                    ctx.shadowBlur = 12;
                } else if (isRed) {
                    ctx.shadowColor = 'rgba(239, 83, 80, 0.55)';
                    ctx.shadowBlur = 12;
                }
                roundedRectPath(ctx, x, y, w, h, 10);
                ctx.strokeStyle = isFocus ? palette.focus : borderColor;
                ctx.lineWidth = 2;
                ctx.setLineDash([5, 4]);
                ctx.stroke();
                ctx.restore();

                const anonNote = String(p.note || '').trim();
                const anonLabel = FG.getAnonymousSpouseLabel(targetGraph, node);
                const anonImg = p.image ? imgMap.get(p.image) : null;
                const hasAnonImg = !!(anonImg && anonImg.naturalWidth > 0 && anonImg.naturalHeight > 0);

                if (hasAnonImg) {
                    const avX = x + 7;
                    const avY = y + (h - 34) / 2;
                    const avSize = 34;
                    ctx.save();
                    roundedRectPath(ctx, avX, avY, avSize, avSize, 6);
                    ctx.clip();
                    const iw = anonImg.naturalWidth;
                    const ih = anonImg.naturalHeight;
                    const sc = Math.max(avSize / iw, avSize / ih);
                    const sw = avSize / sc;
                    const sh = avSize / sc;
                    ctx.drawImage(anonImg, (iw - sw) / 2, (ih - sh) * 0.22, sw, sh, avX, avY, avSize, avSize);
                    ctx.restore();

                    const tx = avX + avSize + 7;
                    const maxTW = x + w - 7 - tx;
                    if (anonNote) {
                        ctx.save();
                        ctx.font = `520 8.6px ${palette.font}`;
                        ctx.fillStyle = borderColor;
                        ctx.textAlign = 'left';
                        ctx.textBaseline = 'top';
                        const noteLines = wrapText(ctx, anonNote, maxTW, 3);
                        const lh = 10.5;
                        let ny = y + (h - noteLines.length * lh) / 2;
                        noteLines.forEach(nl => {
                            ctx.fillText(nl, tx, ny);
                            ny += lh;
                        });
                        ctx.restore();
                    } else if (anonLabel) {
                        ctx.save();
                        ctx.font = `650 10.5px ${palette.font}`;
                        ctx.fillStyle = palette.spouse;
                        ctx.textAlign = 'left';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(anonLabel, tx, y + h / 2 + 0.5);
                        ctx.restore();
                    }
                } else if (anonNote) {
                    ctx.save();
                    ctx.font = `520 8.6px ${palette.font}`;
                    ctx.fillStyle = borderColor;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'top';
                    const noteLines = wrapText(ctx, anonNote, w - 16, 3);
                    const lh = 10.5;
                    let ny = y + (h - noteLines.length * lh) / 2;
                    noteLines.forEach(nl => {
                        ctx.fillText(nl, x + w / 2, ny);
                        ny += lh;
                    });
                    ctx.restore();
                } else if (anonLabel) {
                    ctx.save();
                    ctx.font = `650 10.5px ${palette.font}`;
                    ctx.fillStyle = palette.spouse;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(anonLabel, x + w / 2, y + h / 2 + 0.5);
                    ctx.restore();
                }

                if (p.deceased) drawDeceasedHalo(ctx, x, y);
            } else {
                const bgFill = gKey === 'male' ? palette.cardBgMale : (gKey === 'female' ? palette.cardBgFemale : palette.cardBgUnknown);
                ctx.save();
                if (isFocus) {
                    ctx.shadowColor = 'rgba(255, 221, 0, 0.75)';
                    ctx.shadowBlur = 22;
                } else if (isYellow) {
                    ctx.shadowColor = 'rgba(255, 221, 0, 0.55)';
                    ctx.shadowBlur = 14;
                } else if (isRed) {
                    ctx.shadowColor = 'rgba(239, 83, 80, 0.55)';
                    ctx.shadowBlur = 14;
                } else {
                    ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
                    ctx.shadowBlur = 6;
                    ctx.shadowOffsetY = 2;
                }
                roundedRectPath(ctx, x, y, w, h, 10);
                ctx.fillStyle = bgFill;
                ctx.fill();
                ctx.shadowBlur = 0;
                ctx.shadowOffsetY = 0;
                ctx.lineWidth = 2;
                ctx.strokeStyle = isFocus ? palette.focus : borderColor;
                ctx.stroke();
                ctx.restore();

                // Clipped Avatar (34x34, inset 5px)
                const avX = x + 7;
                const avY = y + (h - 34) / 2;
                const avSize = 34;
                ctx.save();
                roundedRectPath(ctx, avX, avY, avSize, avSize, 6);
                ctx.clip();
                ctx.fillStyle = FG.genderBgColor(p.gender);
                ctx.fillRect(avX, avY, avSize, avSize);

                const img = p.image ? imgMap.get(p.image) : null;
                if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
                    // object-fit: cover; object-position: center 22%
                    const iw = img.naturalWidth;
                    const ih = img.naturalHeight;
                    const scale = Math.max(avSize / iw, avSize / ih);
                    const sw = avSize / scale;
                    const sh = avSize / scale;
                    const sx = (iw - sw) / 2;
                    const sy = (ih - sh) * 0.22;
                    ctx.drawImage(img, sx, sy, sw, sh, avX, avY, avSize, avSize);
                } else {
                    ctx.fillStyle = 'rgba(244, 248, 255, 0.94)';
                    ctx.font = `600 11.5px ${palette.font}`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(FG.toInitials(p), avX + avSize / 2, avY + avSize / 2 + 0.5);
                }
                ctx.restore();

                // Text lines
                const tx = avX + avSize + 7;
                const maxTW = x + w - 7 - tx;
                const hasRealName = !!String(p.name || '').trim();
                const hasNick = hasRealName && !!p.nickname;
                const years = FG.formatYears(p);
                const metaText = years || p.note || '';
                const hasMeta = !!metaText;
                const maxNameLines = (!hasNick && !hasMeta) ? 3 : ((!hasNick || !hasMeta) ? 2 : 1);

                const nameFont = `600 11.2px ${palette.font}`;
                const nameColor = hasRealName ? palette.cardText : palette.cardNick;
                ctx.font = nameFont;
                const nameLines = wrapText(ctx, FG.displayName(p, false), maxTW, maxNameLines);

                const lines = [];
                nameLines.forEach(nl => {
                    lines.push({
                        text: nl,
                        font: nameFont,
                        color: nameColor,
                        lh: maxNameLines === 3 ? 12.2 : 13
                    });
                });
                if (hasNick) {
                    lines.push({
                        text: truncateText(ctx, p.nickname, maxTW),
                        font: `540 9.4px ${palette.font}`,
                        color: palette.cardNick,
                        lh: 11.5
                    });
                }
                if (hasMeta) {
                    lines.push({
                        text: truncateText(ctx, metaText, maxTW),
                        font: `520 8.6px ${palette.font}`,
                        color: p.deceased ? palette.cardLate : palette.cardMeta,
                        lh: 11
                    });
                }
                const blockTextH = lines.reduce((acc, l) => acc + l.lh, 0);
                let ly = y + (h - blockTextH) / 2;
                const nameTopY = ly;
                ctx.save();
                ctx.textAlign = 'left';
                ctx.textBaseline = 'top';
                if (p.deceased) {
                    ctx.font = `600 9.5px ${palette.font}`;
                    ctx.fillStyle = nameColor;
                    ctx.fillText('৺', tx - 5, nameTopY - 5);
                }
                lines.forEach(l => {
                    ctx.font = l.font;
                    ctx.fillStyle = l.color;
                    ctx.fillText(l.text, tx, ly);
                    ly += l.lh;
                });
                ctx.restore();

                if (p.deceased) drawDeceasedHalo(ctx, x, y);
            }

            // Exit/entrance count badges
            const childCount = childExitCounts.get(node.id) || 0;
            const wifeCount = wifeExitCounts.get(node.id) || 0;
            const husbandCount = wifeEntranceHusbandCount.get(node.id) || 0;
            if (childCount >= 1) {
                drawCountBadge(ctx, x + w, y + h / 2, childCount, false, palette.spouse);
            } else if (wifeCount >= 2) {
                drawCountBadge(ctx, x + w, y + h / 2, wifeCount, true, palette.spouse);
            }
            if (husbandCount >= 2) {
                drawCountBadge(ctx, x, y + h / 2, husbandCount, true, palette.spouse);
            }
        });

        // 5. Footer bar (optional person counts + legends + total people / anonymous count)
        const total = targetGraph.stats ? targetGraph.stats.people : targetGraph.allPeople.length;
        const anon = targetGraph.stats ? targetGraph.stats.anonymous : targetGraph.allPeople.filter(p => p.isAnon).length;
        drawFooter(ctx, palette, worldW, worldH, footerH, total, anon, personSummaryText);

        // 6. Encode JPEG -> wrap in PDF 1.4 -> trigger download
        const jpegBlob = await new Promise((resolve, reject) => {
            canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('Canvas JPEG export failed.'))),
                'image/jpeg',
                0.92
            );
        });
        const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
        const pdfBlob = buildPdfFromJpeg(jpegBytes, canvas.width, canvas.height);

        const url = URL.createObjectURL(pdfBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    return {
        exportGraphToPdf,
        buildPdfFromJpeg
    };
})();
