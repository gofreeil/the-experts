<script lang="ts">
    import { page } from '$app/state';
    import { problemsStore, formatTimeAgo, formatBounty, localizeProblem } from '$lib/problemsStore.svelte';
    import { teamBySlug } from '$lib/teamsData';
    import { onMount, tick } from 'svelte';
    import { useI18n } from '$lib/i18n/context';
    import type { MessageKey } from '$lib/i18n/translate';
    import { toAmount } from '$lib/fieldLimits';

    const i18n = useI18n();

    onMount(() => problemsStore.refresh());

    let id = $derived(page.params.id);
    let stored = $derived(problemsStore.items.find((p) => p.id === id));
    // בעיית הדגמה מוצגת בשפת הגולש; בעיה שגולש כתב נשארת כפי שנכתבה
    let problem = $derived(stored ? localizeProblem(stored, i18n.locale) : undefined);
    let team = $derived(problem ? teamBySlug(problem.category, i18n.locale) : undefined);

    // טופס הצעת פתרון
    let solverName = $state('');
    let contact = $state('');
    let proposal = $state('');
    // טקסט ולא type="number": שדה מספר דוחה "1,500" ו-"₪" ומשאיר את הערך ריק בלי שום הסבר
    const MAX_PRICE = 1_000_000;
    let askingText = $state('');
    let showForm = $state(false);
    let justSubmitted = $state(false);
    let formError = $state('');

    /** גוללים אל ההודעה שליד הכפתור — הודעה מחוץ למסך נראית כמו "לחצתי ולא קרה כלום" */
    async function showFeedback() {
        await tick();
        document.getElementById('solution-feedback')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    /**
     * מה חסר, לפי סדר השדות, ובאיזה שדה להתמקד. בדיקה משלנו במקום כפתור כבוי:
     * כפתור נעול בלי הסבר נראה כמו "לחצתי ולא קרה כלום".
     */
    function check(): { message: string; field: string } | null {
        const lacking: { field: string; label: string }[] = [];
        const minLen = (field: string, label: MessageKey, value: string, n: number) => {
            if (value.trim().length < n) lacking.push({ field, label: `${i18n.t(label)} (${i18n.t('newProblem.minChars', { n })})` });
        };
        minLen('solverName', 'pd.yourName', solverName, 2);
        minLen('solverContact', 'newProblem.contact', contact, 5);
        minLen('proposal', 'pd.proposalLabel', proposal, 30);
        const price = toAmount(askingText);
        if (price === null || price > MAX_PRICE) {
            lacking.push({ field: 'askingPrice', label: `${i18n.t('pd.askingPrice')} (${i18n.t('newProblem.amountBad')})` });
        }
        if (!lacking.length) return null;
        return { message: `${i18n.t('form.missing')} ${lacking.map((l) => l.label).join(' · ')}`, field: lacking[0].field };
    }

    function submitSolution() {
        if (!problem) return;
        const bad = check();
        if (bad) {
            formError = bad.message;
            void showFeedback();
            tick().then(() => document.getElementById(bad.field)?.focus({ preventScroll: true }));
            return;
        }
        const sol = problemsStore.addSolution(problem.id, {
            solverName: solverName.trim(),
            contact: contact.trim(),
            proposal: proposal.trim(),
            askingPrice: toAmount(askingText) as number
        });
        if (!sol) {
            // לא נמחק כלום: מה שהוקלד נשאר בטופס
            formError = i18n.t('form.failed');
            void showFeedback();
            return;
        }
        formError = '';
        solverName = '';
        contact = '';
        proposal = '';
        askingText = '';
        showForm = false;
        justSubmitted = true;
        setTimeout(() => (justSubmitted = false), 4000);
    }
</script>

<svelte:head>
    <title>{problem ? problem.title : i18n.t('problem.one')} - {i18n.t('board.title')}</title>
</svelte:head>

<section class="page">
    <a href="/problems" class="back">{i18n.t('board.back')}</a>

    {#if !problem}
        <div class="not-found">
            <div class="emoji-big">🤔</div>
            <h2>{i18n.t('pd.notFound')}</h2>
            <p>{i18n.t('pd.notFoundNote')}</p>
            <a href="/problems" class="btn-primary">{i18n.t('pd.allProblems')}</a>
        </div>
    {:else}
        <article class="problem" style="--c:{team?.color ?? '#f59e0b'}">
            <div class="head">
                <span class="badge badge-{problem.type}">
                    {problem.type === 'community' ? `🏘️ ${i18n.t('board.community')}` : `👤 ${i18n.t('board.individual')}`}
                </span>
                <span class="status status-{problem.status}">
                    {problem.status === 'open' ? `🟢 ${i18n.t('pd.statusOpen')}` : problem.status === 'in-progress' ? `🟡 ${i18n.t('pd.statusProgress')}` : `⚪ ${i18n.t('pd.statusSolved')}`}
                </span>
                <span class="bounty">{formatBounty(problem.bounty, i18n.locale)}</span>
            </div>

            <h1 class="ptitle">{problem.title}</h1>

            <div class="poster">
                <div class="team-chip">
                    {#if team?.image}<img src={team.image} alt={team.name} width="24" height="24" loading="lazy" decoding="async" />{:else}<span class="t-emoji">{team?.emoji ?? '🔧'}</span>{/if}
                    <span>{team?.name ?? problem.category}</span>
                </div>
                <div class="poster-info">
                    <strong>{problem.posterName}</strong>
                    <span class="dim">•</span>
                    <span class="dim">{formatTimeAgo(problem.createdAt, i18n.locale)}</span>
                </div>
            </div>

            <p class="pdesc">{problem.description}</p>

            <div class="contact-box">
                <span class="contact-label">📞 {i18n.t('pd.posterContact')}</span>
                <span class="contact-value">{problem.contact}</span>
            </div>
        </article>

        <!-- אזור הצעות פתרון -->
        <section class="solutions">
            <div class="sol-head">
                <h2>{i18n.t('pd.proposals', { n: problem.solutions.length })}</h2>
                {#if !showForm}
                    <button class="btn-primary" onclick={() => showForm = true}>
                        ✍️ {i18n.t('pd.propose')}
                    </button>
                {/if}
            </div>

            {#if justSubmitted}
                <div class="ok">✅ {i18n.t('pd.submitted')}</div>
            {/if}

            {#if problemsStore.storageFailed}
                <!-- ההצעה/הבעיה נוספו בזיכרון הדף אבל לא נשמרו בדפדפן: אחרת "נשלח" נעלם ברענון בלי הסבר -->
                <div class="error" role="alert">{i18n.t('pd.storageFailed')}</div>
            {/if}

            {#if showForm}
                <!-- novalidate: הבדיקה שלנו (check) מציגה מה חסר ליד הכפתור; בועת הדפדפן לא מוצגת בדפדפני-פנים של וואטסאפ/טלגרם -->
                <form class="solform" novalidate onsubmit={(e) => { e.preventDefault(); submitSolution(); }}>
                    <h3>{i18n.t('pd.yourProposal')}</h3>

                    <div class="srow">
                        <div class="sfield">
                            <label for="solverName">{i18n.t('pd.yourName')}</label>
                            <input id="solverName" type="text" bind:value={solverName} maxlength="60" autocomplete="name" placeholder={i18n.t('pd.fullName')} />
                        </div>
                        <div class="sfield">
                            <label for="solverContact">{i18n.t('newProblem.contact')}</label>
                            <input id="solverContact" type="text" bind:value={contact} maxlength="120" placeholder={i18n.t('pd.contactPh')} />
                        </div>
                    </div>

                    <div class="sfield">
                        <label for="proposal">{i18n.t('pd.proposalLabel')}</label>
                        <textarea id="proposal" bind:value={proposal} rows="4"
                                  placeholder={i18n.t('pd.proposalPh')}
                                  maxlength="1500"></textarea>
                        <small>{proposal.length} / 1500</small>
                    </div>

                    <div class="sfield">
                        <label for="askingPrice">{i18n.t('pd.askingPrice')}</label>
                        <input id="askingPrice" type="text" inputmode="numeric" autocomplete="off" maxlength="12"
                               bind:value={askingText}
                               placeholder={i18n.t('pd.askingPh', { budget: formatBounty(problem.bounty, i18n.locale) })} />
                    </div>

                    {#if formError}
                        <div id="solution-feedback" class="error" role="alert">{formError}</div>
                    {/if}

                    <div class="sactions">
                        <button type="submit" class="btn-primary">{i18n.t('pd.submit')}</button>
                        <button type="button" class="btn-ghost" onclick={() => showForm = false}>{i18n.t('common.cancel')}</button>
                    </div>
                </form>
            {/if}

            {#if problem.solutions.length === 0}
                <div class="no-sol">
                    <p>{i18n.t('pd.noProposals')}</p>
                </div>
            {:else}
                <div class="sol-list">
                    {#each problem.solutions as s (s.id)}
                        <div class="sol-card">
                            <div class="sol-top">
                                <strong>{s.solverName}</strong>
                                <span class="ask">{formatBounty(s.askingPrice, i18n.locale)}</span>
                            </div>
                            <p class="sol-text">{s.proposal}</p>
                            <div class="sol-bot">
                                <span class="dim">📞 {s.contact}</span>
                                <span class="dim">{formatTimeAgo(s.createdAt, i18n.locale)}</span>
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        </section>
    {/if}
</section>

<style>
    .page {
        max-width: 820px; margin: 0 auto;
        padding: 1.5rem 1rem 4rem;
    }

    .back {
        display: inline-block; margin-bottom: 1rem;
        color: #fbbf24; text-decoration: none; font-size: 0.9rem;
    }
    .back:hover { color: #fde047; }

    .not-found { text-align: center; padding: 3rem 1rem; }
    .emoji-big { font-size: 3.5rem; margin-bottom: 0.5rem; }
    .not-found h2 { color: #f1f5f9; margin-bottom: 0.4rem; }
    .not-found p { color: #94a3b8; margin-bottom: 1.5rem; }

    .problem {
        background: linear-gradient(135deg, rgba(15, 23, 42, 0.85), rgba(30, 41, 59, 0.7));
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-inline-start: 5px solid var(--c, #f59e0b);
        border-radius: 0.85rem;
        padding: 1.5rem;
        margin-bottom: 1.8rem;
    }

    .head {
        display: flex; gap: 0.6rem; align-items: center;
        flex-wrap: wrap; margin-bottom: 1rem;
    }

    .badge, .status {
        font-size: 0.78rem; font-weight: 700;
        padding: 0.28rem 0.7rem; border-radius: 999px;
    }
    .badge-individual { background: rgba(96, 165, 250, 0.2); color: #93c5fd; }
    .badge-community  { background: rgba(34, 197, 94, 0.2); color: #86efac; }

    .status-open { background: rgba(34, 197, 94, 0.15); color: #86efac; }
    .status-in-progress { background: rgba(234, 179, 8, 0.15); color: #fde047; }
    .status-solved { background: rgba(148, 163, 184, 0.15); color: #cbd5e1; }

    .bounty {
        margin-right: auto;
        font-weight: 800; font-size: 1.4rem;
        color: #fbbf24;
    }

    .ptitle {
        font-size: clamp(1.4rem, 3.5vw, 2rem);
        font-weight: 800; color: #f8fafc;
        margin-bottom: 0.9rem; line-height: 1.25;
    }

    .poster {
        display: flex; gap: 1rem; flex-wrap: wrap;
        align-items: center; margin-bottom: 1rem;
        padding-bottom: 1rem;
        border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    }
    .team-chip {
        display: flex; align-items: center; gap: 0.5rem;
        background: rgba(255, 255, 255, 0.07);
        padding: 0.35rem 0.7rem;
        border-radius: 999px;
        color: #cbd5e1; font-size: 0.85rem; font-weight: 600;
    }
    .team-chip img { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; }
    .t-emoji { font-size: 1.1rem; }
    .poster-info { color: #cbd5e1; font-size: 0.9rem; }
    .dim { color: #64748b; }

    .pdesc {
        color: #e2e8f0; line-height: 1.6;
        white-space: pre-wrap;
        margin-bottom: 1.2rem;
    }

    .contact-box {
        background: rgba(245, 158, 11, 0.08);
        border: 1px solid rgba(245, 158, 11, 0.25);
        border-radius: 0.6rem;
        padding: 0.8rem 1rem;
        display: flex; gap: 0.7rem; flex-wrap: wrap; align-items: center;
    }
    .contact-label { color: #fbbf24; font-weight: 700; font-size: 0.9rem; }
    .contact-value { color: #f1f5f9; font-weight: 600; }

    /* פתרונות */
    .solutions {
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 0.85rem; padding: 1.4rem;
    }
    .sol-head {
        display: flex; justify-content: space-between; align-items: center;
        margin-bottom: 1rem; gap: 0.7rem; flex-wrap: wrap;
    }
    .sol-head h2 {
        color: #f1f5f9; font-size: 1.25rem; font-weight: 800;
    }

    .ok {
        background: rgba(34, 197, 94, 0.15);
        border: 1px solid rgba(34, 197, 94, 0.4);
        color: #86efac;
        padding: 0.7rem 0.9rem;
        border-radius: 0.5rem;
        margin-bottom: 1rem;
    }

    .error {
        background: rgba(239, 68, 68, 0.15);
        border: 1px solid rgba(239, 68, 68, 0.4);
        color: #fecaca;
        padding: 0.7rem 0.9rem;
        border-radius: 0.5rem;
        font-size: 0.88rem;
        margin-bottom: 1rem;
    }
    .solform .error { margin-bottom: 0; }

    .no-sol {
        text-align: center; padding: 1.5rem;
        color: #64748b;
    }

    .sol-list { display: flex; flex-direction: column; gap: 0.8rem; }
    .sol-card {
        background: rgba(15, 23, 42, 0.6);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 0.7rem;
        padding: 1rem;
    }
    .sol-top {
        display: flex; justify-content: space-between; align-items: center;
        margin-bottom: 0.5rem;
    }
    .sol-top strong { color: #f1f5f9; }
    .ask { color: #fbbf24; font-weight: 800; }
    .sol-text { color: #e2e8f0; line-height: 1.5; margin-bottom: 0.6rem; white-space: pre-wrap; }
    .sol-bot {
        display: flex; justify-content: space-between;
        font-size: 0.8rem;
    }

    /* טופס הצעה */
    .solform {
        background: rgba(15, 23, 42, 0.6);
        border: 1px solid rgba(245, 158, 11, 0.3);
        border-radius: 0.7rem;
        padding: 1.2rem;
        margin-bottom: 1.2rem;
        display: flex; flex-direction: column; gap: 0.9rem;
    }
    .solform h3 {
        color: #fbbf24; font-size: 1rem; font-weight: 700;
    }
    .srow { display: grid; grid-template-columns: 1fr 1fr; gap: 0.8rem; }
    .sfield { display: flex; flex-direction: column; gap: 0.35rem; }
    .sfield label { color: #cbd5e1; font-size: 0.85rem; font-weight: 600; }
    .sfield small { color: #64748b; font-size: 0.75rem; text-align: left; }

    .solform input, .solform textarea {
        background: rgba(15, 23, 42, 0.8);
        color: #f1f5f9;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 0.5rem;
        padding: 0.65rem 0.85rem;
        font-size: 0.93rem;
        font-family: inherit;
    }
    .solform input:focus, .solform textarea:focus {
        outline: none;
        border-color: #f59e0b;
        box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.15);
    }
    .solform textarea { resize: vertical; min-height: 100px; }

    .sactions { display: flex; gap: 0.6rem; }

    .btn-primary {
        background: linear-gradient(135deg, #f59e0b, #ea580c);
        color: #1a0c00;
        padding: 0.7rem 1.3rem;
        border: none; border-radius: 0.6rem;
        font-weight: 800;
        cursor: pointer;
        text-decoration: none;
        display: inline-block;
        box-shadow: 0 4px 14px rgba(245, 158, 11, 0.4);
        transition: transform 0.2s;
    }
    .btn-primary:hover:not(:disabled) { transform: translateY(-2px); }
    .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }

    .btn-ghost {
        background: rgba(255, 255, 255, 0.08);
        color: #e2e8f0;
        padding: 0.7rem 1.1rem;
        border-radius: 0.6rem;
        font-weight: 600;
        border: 1px solid rgba(255, 255, 255, 0.12);
        cursor: pointer;
    }

    @media (max-width: 640px) {
        .srow { grid-template-columns: 1fr; }
    }
</style>
