<script lang="ts">
    import { adPopup, closeAdPopup } from '$lib/adPopupStore';
    import { goto } from '$app/navigation';
    import { onDestroy } from 'svelte';
    import type { AdSource } from '$lib/adsData';
    import { useI18n } from '$lib/i18n/context';
    import MobileAdCard from '$lib/components/MobileAdCard.svelte';
    import { markAdSeen, trackAdClick } from '$lib/adTrack';

    const i18n = useI18n();

    let popup = $state<{ ad: AdSource; pendingHref?: string } | null>(null);
    // הטקסטים של המודעה בשפה הנוכחית (המאגר עצמו דו-לשוני)
    const ad = $derived(popup ? i18n.l(popup.ad) : null);
    let countdown = $state(5);
    let timer: ReturnType<typeof setInterval> | null = null;

    const unsubscribe = adPopup.subscribe(val => {
        popup = val;
        if (val) {
            countdown = 5;
            if (timer) clearInterval(timer);
            timer = setInterval(() => {
                countdown -= 1;
                if (countdown <= 0) {
                    handleClose();
                }
            }, 1000);
        } else {
            if (timer) { clearInterval(timer); timer = null; }
        }
    });

    // חשיפה למודעה מהבילדר (adId קיים רק בהן)
    $effect(() => {
        if (popup) markAdSeen(popup.ad.adId);
    });

    function handleClose() {
        const href = popup?.pendingHref;
        closeAdPopup();
        if (href) goto(href);
    }

    onDestroy(() => {
        unsubscribe();
        if (timer) clearInterval(timer);
    });
</script>

{#if popup && ad}
<!-- מוצג רק במובייל -->
<div class="lg:hidden">
    <!-- Overlay -->
    <button
        class="fixed inset-0 bg-black/70 z-[2000] cursor-pointer"
        style="border: none; padding: 0;"
        onclick={handleClose}
        aria-label={i18n.t('ads.closeAd')}
    ></button>

    <!-- Popup -->
    <div class="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[2001] w-[90vw] max-w-sm rounded-2xl overflow-hidden shadow-2xl">

        <!-- Countdown progress bar -->
        <div class="absolute top-0 left-0 right-0 h-1 bg-white/20 z-10">
            <div
                class="h-full bg-purple-500 transition-[width] duration-1000 ease-linear"
                style="width: {(countdown / 5) * 100}%"
            ></div>
        </div>

        {#if ad.card?.style?.readyMade}
        <!-- פרסומת מוכנה: התמונה שהמפרסם עיצב (ריבוע 1:1, READY_MADE_MOBILE)
             כמו שהיא, וכולה קישור. בלי קובץ לנייד מוצג קובץ המחשב, מוקטן. -->
        <button
            onclick={handleClose}
            class="close-countdown"
            aria-label={i18n.t('common.close')}
        >
            {countdown}
        </button>
        <a
            href={ad.href}
            aria-label={ad.title}
            onclick={() => { trackAdClick(ad.adId); closeAdPopup(); }}
            class="block aspect-square w-full bg-[#0f172a]"
        >
            <img src={ad.card.image} alt={ad.title} decoding="async" class="w-full h-full object-contain" />
        </a>
        {:else if ad.card}
        <!-- פרסומת משולמת: אותו כרטיס בדיוק כמו התצוגה בשלב 7 בבילדר.
             דף הנחיתה (/ads/<id>) הוא יעד פנימי ונפתח באותה לשונית. -->
        <MobileAdCard
            title={ad.title}
            subtitle={ad.description}
            cta={ad.cta}
            showCta={Boolean(ad.cta)}
            image={ad.card.image}
            imageFit={ad.card.fit}
            logo={ad.card.logo}
            gradient={ad.gradientCss ?? ''}
            st={ad.card.style}
            {countdown}
            closeLabel={i18n.t('common.close')}
            onclose={handleClose}
            href={ad.href}
            onctaclick={() => { trackAdClick(ad.adId); closeAdPopup(); }}
        />
        {:else}
        <!-- Close button with countdown -->
        <button
            onclick={handleClose}
            class="close-countdown"
            aria-label={i18n.t('common.close')}
        >
            {countdown}
        </button>

        <!-- Ad image -->
        <div class="relative h-44 w-full">
            <img
                src={ad.image}
                alt={ad.title}
                decoding="async"
                class="w-full h-full object-cover"
            />
            <div class="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent"></div>
        </div>

        <!-- Ad content -->
        <div class="bg-[#0f172a] p-4">
            <h3 class="text-lg font-black bg-gradient-to-r {ad.color} bg-clip-text text-transparent mb-1 leading-tight">
                {ad.title}
            </h3>
            <p class="text-gray-300 text-sm mb-3 leading-snug">{ad.description}</p>
            {#if ad.cta}
            <a
                href={ad.href}
                target={ad.adId ? undefined : "_blank"}
                rel={ad.adId ? undefined : "noopener noreferrer"}
                aria-label={ad.adId ? `${ad.cta} – ${ad.title}` : i18n.t('ads.newWindowLabel', { cta: ad.cta, title: ad.title })}
                onclick={() => { trackAdClick(ad.adId); closeAdPopup(); }}
                class="block w-full text-center py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white text-sm font-bold hover:from-purple-500 hover:to-indigo-500 transition-all"
            >
                {#if i18n.rtl}← {ad.cta}{:else}{ad.cta} →{/if}
            </a>
            {/if}
        </div>
        {/if}
    </div>
</div>
{/if}

<style>
    .close-countdown {
        position: absolute;
        top: 0.5rem;
        left: 0.5rem;
        z-index: 10;
        width: 2rem;
        height: 2rem;
        border-radius: 50%;
        background: rgba(0, 0, 0, 0.55);
        border: 1px solid rgba(255, 255, 255, 0.25);
        color: #fff;
        font-size: 0.8rem;
        font-weight: 700;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.2s;
    }
    .close-countdown:hover {
        background: rgba(0, 0, 0, 0.8);
    }
</style>
