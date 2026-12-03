"""Automated 1080p Screenshot & Narrated Walkthrough Video Producer for OmniPulse."""

from __future__ import annotations

import asyncio
import re
import subprocess
import sys
import time
from pathlib import Path

import aiohttp.connector
import aiohttp.resolver
import edge_tts
import httpx
import imageio_ffmpeg
from playwright.async_api import async_playwright

# Force aiohttp on Windows to use OS-native ThreadedResolver instead of broken c-ares/aiodns IPv6 stub
aiohttp.resolver.DefaultResolver = aiohttp.resolver.ThreadedResolver
aiohttp.connector.DefaultResolver = aiohttp.resolver.ThreadedResolver

ROOT_DIR = Path(__file__).resolve().parents[1]
SCREENSHOT_DIR = ROOT_DIR / "docs" / "screenshots"
VIDEO_DIR = ROOT_DIR / "demo_video"
RAW_VIDEO_DIR = VIDEO_DIR / "raw"
AUDIO_DIR = VIDEO_DIR / "audio"

VOICE = "en-US-AndrewMultilingualNeural"

NARRATION_SEGMENTS = [
    (
        "seg1_intro",
        "Meet OmniPulse: an autonomous, sub-second cross-rollup arbitrage and liquidity circuit-breaker engine "
        "built natively for the Reactive Omni Buildathon under Track 1: Every Second Counts. "
        "With Base Sepolia running 200-millisecond Denim flashblocks and Unichain running 1-second blocks, "
        "legacy 7-second reactive virtual machines expose liquidity providers to over 35 Base blocks of toxic arbitrage. "
        "OmniPulse leverages Reactive Lasna Omni's instant CometBFT finality and Solidity 0.8.29 system callbacks "
        "to compress cross-chain detection and execution down to under one second.",
    ),
    (
        "seg2_contracts",
        "Every contract in OmniPulse is deployed, funded, and exact-match verified across Base Sepolia, "
        "Reactive Lasna Omni, and Unichain Sepolia, using 100 percent timestamp-based risk windows "
        "with zero block-number timers. "
        "Our terminal streams live JSON-RPC block heights, gas prices, and Lasna reactor reserves in real time.",
    ),
    (
        "seg3_loops",
        "Here are three real multi-chain loops settled live on testnet. "
        "In Loop 1, a 118-basis-point whale buy shock on Base Sepolia triggers OmniPulseReactor on Lasna Omni, "
        "settling authenticated callbacks across both Base and Unichain to compress the cross-rollup spread. "
        "In Loop 2, a reverse liquidity shock on Unichain Sepolia triggers bidirectional rebalancing in two Unichain blocks. "
        "And in Loop 3, a flash crash to 3,415 dollars breaches our 3,450 dollar stop-loss band, "
        "firing an autonomous LP circuit breaker back onto Base Sepolia in just 955 milliseconds wall-clock—four Base blocks.",
    ),
    (
        "seg4_quant",
        "Finally, our interactive Loss-Versus-Rebalancing Quant Lab models exponential spread decay and continuous-time LVR bleed. "
        "Adjusting pool liquidity, initial spread, and measured Omni loop latency demonstrates over a 14x speedup "
        "and more than 90 percent reduction in toxic LVR exposure compared to legacy reactive architectures. "
        "Thank you for reviewing OmniPulse.",
    ),
]


def get_media_duration_sec(ffmpeg_exe: str, media_path: Path) -> float:
    proc = subprocess.run(
        [ffmpeg_exe, "-i", str(media_path)],
        capture_output=True,
        text=True,
        check=False,
    )
    output = (proc.stderr or "") + (proc.stdout or "")
    match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", output)
    if not match:
        raise RuntimeError(f"Could not parse duration from {media_path}: {output[-300:]}")
    hrs, mins, secs = int(match.group(1)), int(match.group(2)), float(match.group(3))
    return hrs * 3600 + mins * 60 + secs


async def synthesize_narration(ffmpeg_exe: str) -> tuple[Path, list[float]]:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    durations: list[float] = []
    mp3_paths: list[Path] = []

    for name, text in NARRATION_SEGMENTS:
        out_mp3 = AUDIO_DIR / f"{name}.mp3"
        if not (out_mp3.exists() and out_mp3.stat().st_size > 2048):
            for attempt in range(4):
                try:
                    comm = edge_tts.Communicate(text, VOICE, rate="+4%")
                    await comm.save(str(out_mp3))
                    break
                except Exception as exc:
                    if attempt == 3:
                        raise
                    print(f"  Retrying {name} after TTS transient error ({exc})...")
                    await asyncio.sleep(1.5 * (attempt + 1))
        dur = get_media_duration_sec(ffmpeg_exe, out_mp3)
        durations.append(dur)
        mp3_paths.append(out_mp3)
        print(f"  Synthesized {name}.mp3 ({dur:.2f}s)")

    concat_txt = AUDIO_DIR / "concat_list.txt"
    concat_lines = [f"file '{p.as_posix()}'" for p in mp3_paths]
    concat_txt.write_text("\n".join(concat_lines), encoding="utf-8")

    full_audio = AUDIO_DIR / "full_narration.m4a"
    subprocess.run(
        [
            ffmpeg_exe,
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_txt),
            "-af",
            "apad=pad_dur=1.2",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            str(full_audio),
        ],
        check=True,
        capture_output=True,
    )
    total_dur = get_media_duration_sec(ffmpeg_exe, full_audio)
    print(f"  Combined narration track: {total_dur:.2f}s")
    return full_audio, durations


async def wait_for_backend(url: str, timeout_s: float = 25.0) -> None:
    t0 = time.monotonic()
    async with httpx.AsyncClient(timeout=5.0) as client:
        while time.monotonic() - t0 < timeout_s:
            try:
                resp = await client.get(url)
                if resp.status_code == 200:
                    return
            except Exception:
                await asyncio.sleep(0.4)
    raise RuntimeError(f"Backend did not become ready at {url}")


async def record_browser_walkthrough(seg_durations: list[float]) -> Path:
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    RAW_VIDEO_DIR.mkdir(parents=True, exist_ok=True)
    for old in RAW_VIDEO_DIR.glob("*.webm"):
        old.unlink()

    d1, d2, d3, d4 = seg_durations

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)

        # 1. Clean high-DPI screenshots first
        shot_ctx = await browser.new_context(viewport={"width": 1920, "height": 1080})
        shot_page = await shot_ctx.new_page()
        await shot_page.goto("http://127.0.0.1:8095", wait_until="networkidle")
        await shot_page.wait_for_timeout(1800)

        await shot_page.screenshot(path=str(SCREENSHOT_DIR / "01-telemetry-and-contracts.png"))
        await shot_page.evaluate("window.scrollTo({ top: 360, behavior: 'instant' })")
        await shot_page.wait_for_timeout(400)
        await shot_page.screenshot(path=str(SCREENSHOT_DIR / "02-live-omni-loops.png"))
        await shot_page.evaluate("window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })")
        await shot_page.wait_for_timeout(400)
        await shot_page.screenshot(path=str(SCREENSHOT_DIR / "03-lvr-quant-lab.png"))
        await shot_ctx.close()
        print("  Captured 3 crisp 1920x1080 PNG screenshots in docs/screenshots/")

        # 2. Timed 1920x1080 interactive video walkthrough
        vid_ctx = await browser.new_context(
            viewport={"width": 1920, "height": 1080},
            record_video_dir=str(RAW_VIDEO_DIR),
            record_video_size={"width": 1920, "height": 1080},
        )
        page = await vid_ctx.new_page()
        t_start = time.monotonic()
        await page.goto("http://127.0.0.1:8095", wait_until="networkidle")

        # Inject subtle glowing presentation cursor & live caption banner for visual dynamism
        await page.evaluate(
            """() => {
              const badge = document.createElement('div');
              badge.id = 'demo-live-banner';
              badge.style.cssText = 'position:fixed;bottom:22px;right:28px;z-index:9999;padding:10px 18px;border-radius:10px;background:rgba(15,23,42,0.92);border:1px solid rgba(34,211,238,0.45);color:#e2e8f0;font-family:monospace;font-size:13px;box-shadow:0 10px 30px rgba(0,0,0,0.5);transition:all 0.3s ease;';
              badge.textContent = 'LIVE RPC TELEMETRY · BASE SEPOLIA (200ms) + LASNA OMNI (~1s) + UNICHAIN (1s)';
              document.body.appendChild(badge);
            }"""
        )

        # Segment 1: Hero KPI overview + gentle scroll across top telemetry
        rem1 = max(2.0, d1 - (time.monotonic() - t_start))
        await page.wait_for_timeout(int(rem1 * 450))
        await page.evaluate(
            "document.getElementById('demo-live-banner').textContent = '100% TIMESTAMP-SAFE · ZERO BLOCK-NUMBER TIMERS · 955ms FULL LOOP';"
        )
        await page.mouse.move(420, 190, steps=25)
        await page.wait_for_timeout(int(rem1 * 550))

        # Segment 2: Highlight Verified Multi-Chain Contracts Registry
        t_seg2 = time.monotonic()
        await page.evaluate("window.scrollTo({ top: 180, behavior: 'smooth' })")
        await page.evaluate(
            "document.getElementById('demo-live-banner').textContent = '5/5 SMART CONTRACTS EXACT-MATCH VERIFIED ON SOURCIFY & BLOCKSCOUT';"
        )
        await page.mouse.move(640, 390, steps=30)
        await page.wait_for_timeout(int(max(1.5, d2 * 0.5) * 1000))
        await page.mouse.move(1180, 390, steps=30)
        rem2 = max(0.5, d2 - (time.monotonic() - t_seg2))
        await page.wait_for_timeout(int(rem2 * 1000))

        # Segment 3: Walk through Loops #1, #2, and #3 (955ms Stop-Loss Circuit Breaker)
        t_seg3 = time.monotonic()
        await page.evaluate("window.scrollTo({ top: 430, behavior: 'smooth' })")
        await page.evaluate(
            "document.getElementById('demo-live-banner').textContent = 'LOOP #1 & #2: CROSS-ROLLUP SPREAD ARBITRAGE (BASE <-> LASNA <-> UNICHAIN)';"
        )
        await page.wait_for_timeout(int(max(2.0, d3 * 0.45) * 1000))
        await page.evaluate("window.scrollTo({ top: 680, behavior: 'smooth' })")
        await page.evaluate(
            "document.getElementById('demo-live-banner').textContent = 'LOOP #3: 955ms AUTONOMOUS LP STOP-LOSS CIRCUIT BREAKER (4 BASE BLOCKS)';"
        )
        rem3 = max(1.0, d3 - (time.monotonic() - t_seg3))
        await page.wait_for_timeout(int(rem3 * 1000))

        # Segment 4: Interactive LVR Quant Lab slider recalculations
        t_seg4 = time.monotonic()
        await page.evaluate("window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })")
        await page.evaluate(
            "document.getElementById('demo-live-banner').textContent = 'QUANT LVR BENCHMARK: REACTIVE OMNI (~1s) VS LEGACY RVM (~7s)';"
        )
        await page.wait_for_timeout(2000)

        sliders = page.locator("input[type='range']")
        if await sliders.count() >= 3:
            # Adjust Pool Liquidity to $5,500,000
            await sliders.nth(0).fill("5500000")
            await sliders.nth(0).dispatch_event("change")
            await page.wait_for_timeout(2200)
            # Adjust Initial Cross-Rollup Spread to 165 bps
            await sliders.nth(1).fill("165")
            await sliders.nth(1).dispatch_event("change")
            await page.wait_for_timeout(2200)
            # Adjust Measured Omni Loop Latency back to 950 ms
            await sliders.nth(2).fill("950")
            await sliders.nth(2).dispatch_event("change")

        rem4 = max(1.5, d4 + 1.2 - (time.monotonic() - t_seg4))
        await page.wait_for_timeout(int(rem4 * 1000))

        video_obj = page.video
        await vid_ctx.close()
        await browser.close()

        if video_obj is None:
            raise RuntimeError("Playwright did not produce a video object")
        webm_path = Path(await video_obj.path())
        print(f"  Recorded raw 1080p browser walkthrough: {webm_path.name}")
        return webm_path


async def main() -> None:
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    print("=== Step 1: Starting FastAPI + Live RPC Telemetry Server on 127.0.0.1:8095 ===")
    server_proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "backend.app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            "8095",
        ],
        cwd=str(ROOT_DIR),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    try:
        await wait_for_backend("http://127.0.0.1:8095/api/telemetry")
        print("  Backend & live multi-chain telemetry online!")

        print("\n=== Step 2: Synthesizing English Narration Track (edge-tts) ===")
        full_audio, seg_durations = await synthesize_narration(ffmpeg_exe)

        print("\n=== Step 3: Recording 1920x1080 Screenshots & Interactive Video ===")
        raw_webm = await record_browser_walkthrough(seg_durations)

        print("\n=== Step 4: Encoding Production H.264 + AAC 1080p MP4 ===")
        final_mp4 = VIDEO_DIR / "omnipulse_demo_1080p.mp4"
        subprocess.run(
            [
                ffmpeg_exe,
                "-y",
                "-i",
                str(raw_webm),
                "-i",
                str(full_audio),
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                "20",
                "-pix_fmt",
                "yuv420p",
                "-r",
                "30",
                "-c:a",
                "copy",
                "-shortest",
                "-movflags",
                "+faststart",
                str(final_mp4),
            ],
            check=True,
            capture_output=True,
        )
        final_dur = get_media_duration_sec(ffmpeg_exe, final_mp4)
        size_mb = final_mp4.stat().st_size / (1024 * 1024)
        print(f"=== DONE: {final_mp4} ({final_dur:.1f}s, {size_mb:.2f} MB) ===")
    finally:
        server_proc.terminate()
        try:
            server_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server_proc.kill()


if __name__ == "__main__":
    asyncio.run(main())
