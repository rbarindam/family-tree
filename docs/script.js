(function() {
    'use strict';

    const THEME_KEY = 'family-tree-docs-theme';
    const CLI = '.venv/bin/python .agents/skills/family-tree-core/scripts/family_tree_cli.py';

    const SKILL_EXAMPLES = [
        {
            prompt: '"x has a son named q"',
            skill: 'family-tree-add-relative',
            cmd: `${CLI} add-child --parent "X" --name "Q" --gender male`,
            desc: 'Creates Q with a globally unique ID, links Q.parent to X\'s couple unit, appends Q to X.kids, validates the graph, saves a backup, and writes atomically.'
        },
        {
            prompt: '"y has q, p, s and p is a boy"',
            skill: 'family-tree-add-relative',
            cmd: `${CLI} add-children --parent "Y" --names "Q,P,S" --boys "P"`,
            desc: 'Marks P as Male and automatically infers the unmentioned siblings Q and S as Female — adding all three in order in a single call.'
        },
        {
            prompt: '"K\'s mother-in-law name is R"',
            skill: 'family-tree-add-relative',
            cmd: `${CLI} add-inlaw --person "K" --relation mother-in-law --name "R"`,
            desc: 'Resolves K\'s spouse, then replaces an existing "Unknown" mother placeholder in place, attaches R to the spouse\'s father, or creates a parent unit if none exists.'
        },
        {
            prompt: '"T died in 2021"',
            skill: 'family-tree-update-person',
            cmd: `${CLI} mark-deceased "T" --year 2021`,
            desc: 'Sets late: true and records life: "Expired.2021" while preserving any existing non-expiry life note such as "Retired".'
        },
        {
            prompt: '"G died yesterday"',
            skill: 'family-tree-update-person',
            cmd: `${CLI} mark-deceased "G" --relative yesterday`,
            desc: 'Computes yesterday\'s exact ISO date in Python — zero calendar hallucination from small language models — and writes life: "Expired.YYYY-MM-DD".'
        },
        {
            prompt: '"T has a sibling sister called Q"',
            skill: 'family-tree-add-relative',
            cmd: `${CLI} add-sibling --person "T" --name "Q" --gender female`,
            desc: 'If T has no parents recorded yet, creates a virtual unnamed parent couple above T and Q; the new branch entry receives its initial label, which remains authoritative thereafter.'
        },
        {
            prompt: '"B has an aunt called Q"',
            skill: 'family-tree-add-relative',
            cmd: `${CLI} add-aunt-uncle --person "B" --name "Q" --gender female`,
            desc: 'Finds the bloodline parent (or creates virtual unnamed parents and grandparents when missing), adds Q as that parent\'s sister, and creates a label for any new branch entry.'
        },
        {
            prompt: '"T\'s kids are in sequence R B H K"',
            skill: 'family-tree-order-children',
            cmd: `${CLI} set-kids-order --parent "T" --order "R,B,H,K"`,
            desc: 'Reorders T\'s children array verbatim (accepts commas, spaces, or arrows) and prints both the Before and After sequences.'
        },
        {
            prompt: '"B is elder than H" (e.g. R→K→H→B → R→B→H→K)',
            skill: 'family-tree-order-children',
            cmd: `${CLI} place-kid --elder "B" --younger "H"\n# Or to swap B and K directly:\n${CLI} swap-kids --a "B" --b "K"`,
            desc: 'Moves B before H and prints Before/After so any ambiguous sibling (like K) is immediately visible — with swap-kids ready for one-shot swaps.'
        }
    ];

    // Theme toggle + theme-aware hero preview
    const themeBtn = document.getElementById('theme-toggle');
    const heroPreviewImg = document.getElementById('hero-preview-img');
    const heroPreviewBtn = document.getElementById('hero-preview-btn');

    function syncHeroPreviewForTheme(theme) {
        if (!heroPreviewImg) return;
        const src = theme === 'light'
            ? heroPreviewImg.dataset.imgLight
            : heroPreviewImg.dataset.imgDark;
        if (!src) return;
        heroPreviewImg.src = src;
        if (heroPreviewBtn) {
            heroPreviewBtn.dataset.lightbox = src;
            heroPreviewBtn.dataset.caption = theme === 'light'
                ? 'Dual-side ancestor and descendant highlighting across the fictional Carter and Okafor branches (light theme).'
                : 'Dual-side ancestor and descendant highlighting across the fictional Carter and Okafor branches (dark theme).';
        }
    }

    syncHeroPreviewForTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');

    if (themeBtn) {
        themeBtn.addEventListener('click', () => {
            const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
            const next = cur === 'light' ? 'dark' : 'light';
            document.documentElement.setAttribute('data-theme', next);
            syncHeroPreviewForTheme(next);
            try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
        });
    }

    // Showcase tabs
    const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
    const showcaseImg = document.getElementById('showcase-img');
    const showcaseUrl = document.getElementById('showcase-url');
    const showcaseCaption = document.getElementById('showcase-caption');
    const showcaseOpen = document.getElementById('showcase-open');

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => {
                b.classList.remove('is-active');
                b.setAttribute('aria-selected', 'false');
            });
            btn.classList.add('is-active');
            btn.setAttribute('aria-selected', 'true');
            const img = btn.dataset.img;
            const url = btn.dataset.url;
            const cap = btn.dataset.caption;
            if (showcaseImg) showcaseImg.src = img;
            if (showcaseUrl) showcaseUrl.textContent = url;
            if (showcaseCaption) showcaseCaption.textContent = cap;
            if (showcaseOpen) {
                showcaseOpen.dataset.lightbox = img;
                showcaseOpen.dataset.caption = cap;
            }
        });
    });

    // AI Skills Explorer
    const promptList = document.getElementById('prompt-list');
    const skillName = document.getElementById('skill-name');
    const skillPrompt = document.getElementById('skill-prompt');
    const skillCmd = document.getElementById('skill-cmd');
    const skillDesc = document.getElementById('skill-desc');

    function selectSkill(idx) {
        const item = SKILL_EXAMPLES[idx];
        if (!item) return;
        Array.from(promptList.querySelectorAll('.prompt-btn')).forEach((el, i) => {
            el.classList.toggle('is-active', i === idx);
        });
        skillName.textContent = item.skill;
        skillPrompt.textContent = item.prompt;
        skillCmd.textContent = item.cmd;
        skillDesc.textContent = item.desc;
    }

    if (promptList) {
        SKILL_EXAMPLES.forEach((item, idx) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'prompt-btn';
            btn.innerHTML = `<span class="prompt-btn-text">${item.prompt}</span><span class="prompt-btn-skill">${item.skill}</span>`;
            btn.addEventListener('click', () => selectSkill(idx));
            promptList.appendChild(btn);
        });
        selectSkill(1);
    }

    // Copy buttons
    document.querySelectorAll('.copy-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const targetId = btn.dataset.copyTarget;
            const text = targetId
                ? (document.getElementById(targetId)?.textContent || '')
                : (btn.dataset.copyText || '');
            if (!text) return;
            try {
                await navigator.clipboard.writeText(text);
                const prev = btn.textContent;
                btn.textContent = 'Copied!';
                setTimeout(() => { btn.textContent = prev; }, 1400);
            } catch (_) {
                btn.textContent = 'Select text';
                setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
            }
        });
    });

    // Lightbox
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const lightboxCaption = document.getElementById('lightbox-caption');
    const lightboxClose = document.getElementById('lightbox-close');

    function closeLightbox() {
        lightbox.classList.add('is-hidden');
        lightboxImg.src = '';
    }

    document.querySelectorAll('[data-lightbox]').forEach(trigger => {
        trigger.addEventListener('click', () => {
            lightboxImg.src = trigger.dataset.lightbox;
            lightboxCaption.textContent = trigger.dataset.caption || '';
            lightbox.classList.remove('is-hidden');
        });
    });

    if (lightboxClose) lightboxClose.addEventListener('click', closeLightbox);
    if (lightbox) {
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox) closeLightbox();
        });
    }
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && lightbox && !lightbox.classList.contains('is-hidden')) {
            closeLightbox();
        }
    });
})();
