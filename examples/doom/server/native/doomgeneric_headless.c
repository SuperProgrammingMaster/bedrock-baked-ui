// Headless 60 FPS interpolated Win32 stdin/stdout binary framebuffer backend for ozkl/doomgeneric.
// Supports native box downsampling + thresholded 4x4 Bayer dithering + RGB555 LUT quantization (--palette)
// or raw RGB24 fallback, emitting [4B "DOOM"][2B w LE][2B h LE][4B seq LE][payload] over binary stdout.

#include <fcntl.h>
#include <io.h>
#include <process.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <windows.h>
#include <mmsystem.h>

#include "doomgeneric.h"
#include "doomkeys.h"

#define KEYQUEUE_SIZE 128

extern void doomgeneric_Tick60(void);
extern void DG_SetInterpFrac(int32_t frac);
extern int dg_interp_enabled;

static int g_frame_fd = -1;
static volatile LONG g_quit = 0;
static uint32_t g_frame_seq = 0;

static LARGE_INTEGER g_qpc_freq;
static double g_inv_qpc_freq = 0.0;
static LARGE_INTEGER g_start_qpc;
static LARGE_INTEGER g_last_tic_qpc;

static int g_out_w = 160;
static int g_out_h = 100;
static int g_target_fps = 60;
static int g_dither = 0;
static int g_has_palette = 0;
static int g_palette_len = 0;
static uint8_t g_palette[256 * 3];
static uint8_t g_lut[32768];

static CRITICAL_SECTION g_key_lock;
static unsigned short g_key_queue[KEYQUEUE_SIZE];
static unsigned int g_key_write = 0;
static unsigned int g_key_read = 0;

#define MAX_PKT_BYTES (12 + DOOMGENERIC_RESX * DOOMGENERIC_RESY * 3)
static uint8_t g_pkt[MAX_PKT_BYTES];

static void init_qpc(void) {
    if (g_qpc_freq.QuadPart == 0) {
        QueryPerformanceFrequency(&g_qpc_freq);
        g_inv_qpc_freq = 1.0 / (double)g_qpc_freq.QuadPart;
        QueryPerformanceCounter(&g_start_qpc);
        g_last_tic_qpc = g_start_qpc;
    }
}

static int load_palette_file(const char *path) {
    FILE *fp = fopen(path, "rb");
    if (!fp) {
        fprintf(stderr, "Failed to open palette file: %s\n", path);
        return -1;
    }
    size_t n = fread(g_palette, 1, sizeof(g_palette), fp);
    fclose(fp);
    if (n < 3 || (n % 3) != 0) {
        fprintf(stderr, "Invalid palette byte length %u in %s\n", (unsigned)n, path);
        return -1;
    }
    g_palette_len = (int)(n / 3);
    g_has_palette = 1;

    for (int r5 = 0; r5 < 32; r5++) {
        int r = (r5 << 3) | (r5 >> 2);
        for (int g5 = 0; g5 < 32; g5++) {
            int g = (g5 << 3) | (g5 >> 2);
            for (int b5 = 0; b5 < 32; b5++) {
                int b = (b5 << 3) | (b5 >> 2);
                int best_idx = 0;
                int best_dist = 0x7fffffff;
                for (int i = 0; i < g_palette_len; i++) {
                    int dr = r - g_palette[i * 3];
                    int dg = g - g_palette[i * 3 + 1];
                    int db = b - g_palette[i * 3 + 2];
                    int dist = 3 * dr * dr + 4 * dg * dg + 2 * db * db;
                    if (dist < best_dist) {
                        best_dist = dist;
                        best_idx = i;
                    }
                }
                g_lut[(r5 << 10) | (g5 << 5) | b5] = (uint8_t)best_idx;
            }
        }
    }
    return 0;
}

static void push_key(int pressed, unsigned char doom_key) {
    EnterCriticalSection(&g_key_lock);
    unsigned int next = (g_key_write + 1) % KEYQUEUE_SIZE;
    if (next != g_key_read) {
        g_key_queue[g_key_write] = (unsigned short)(((pressed ? 1 : 0) << 8) | (doom_key & 0xFF));
        g_key_write = next;
    }
    LeaveCriticalSection(&g_key_lock);
}

static unsigned __stdcall stdin_reader_thread(void *arg) {
    (void)arg;
    char line[128];
    while (!g_quit && fgets(line, sizeof(line), stdin) != NULL) {
        if (line[0] == 'K' || line[0] == 'k') {
            int pressed = 0;
            unsigned int key = 0;
            if (sscanf(line + 1, "%d %x", &pressed, &key) == 2) {
                push_key(pressed, (unsigned char)(key & 0xFF));
            }
        } else if (line[0] == 'Q' || line[0] == 'q') {
            InterlockedExchange(&g_quit, 1);
            break;
        }
    }
    InterlockedExchange(&g_quit, 1);
    return 0;
}

static int write_all(int fd, const uint8_t *buf, int len) {
    int off = 0;
    while (off < len) {
        int n = _write(fd, buf + off, len - off);
        if (n <= 0) return -1;
        off += n;
    }
    return 0;
}

void DG_RecordTicTime(void) {
    QueryPerformanceCounter(&g_last_tic_qpc);
}

void DG_UpdateInterpFrac(void) {
    LARGE_INTEGER now_qpc;
    QueryPerformanceCounter(&now_qpc);
    double elapsed_sec = (double)(now_qpc.QuadPart - g_last_tic_qpc.QuadPart) * g_inv_qpc_freq;
    double frac = elapsed_sec * 35.0;
    if (frac < 0.0) frac = 0.0;
    else if (frac > 1.0) frac = 1.0;
    DG_SetInterpFrac((int32_t)(frac * 65536.0));
}

void DG_Init(void) {
    init_qpc();
}

void DG_DrawFrame(void) {
    if (g_quit || g_frame_fd < 0 || !DG_ScreenBuffer) return;

    g_frame_seq++;

    const int dstW = g_out_w;
    const int dstH = g_out_h;
    const int srcW = DOOMGENERIC_RESX;
    const int srcH = DOOMGENERIC_RESY;

    g_pkt[0] = 'D';
    g_pkt[1] = 'O';
    g_pkt[2] = 'O';
    g_pkt[3] = 'M';
    uint16_t w16 = (uint16_t)dstW;
    uint16_t h16 = (uint16_t)dstH;
    memcpy(g_pkt + 4, &w16, 2);
    memcpy(g_pkt + 6, &h16, 2);
    memcpy(g_pkt + 8, &g_frame_seq, 4);

    static const int bayer4[16] = {
         0,  8,  2, 10,
        12,  4, 14,  6,
         3, 11,  1,  9,
        15,  7, 13,  5
    };

    const uint32_t *src = (const uint32_t *)DG_ScreenBuffer;
    uint8_t *dst = g_pkt + 12;

    for (int dy = 0; dy < dstH; dy++) {
        int sy0 = (dy * srcH) / dstH;
        int sy1 = ((dy + 1) * srcH) / dstH;
        if (sy1 <= sy0) sy1 = sy0 + 1;
        if (sy1 > srcH) sy1 = srcH;

        for (int dx = 0; dx < dstW; dx++) {
            int sx0 = (dx * srcW) / dstW;
            int sx1 = ((dx + 1) * srcW) / dstW;
            if (sx1 <= sx0) sx1 = sx0 + 1;
            if (sx1 > srcW) sx1 = srcW;

            int r = 0, g = 0, b = 0, count = 0;
            for (int sy = sy0; sy < sy1; sy++) {
                const uint32_t *row = src + sy * srcW;
                for (int sx = sx0; sx < sx1; sx++) {
                    uint32_t px = row[sx];
                    r += (int)((px >> 16) & 0xFF);
                    g += (int)((px >> 8) & 0xFF);
                    b += (int)(px & 0xFF);
                    count++;
                }
            }
            int rr = r / count;
            int gg = g / count;
            int bb = b / count;

            if (g_has_palette) {
                uint8_t base = g_lut[((rr & 0xF8) << 7) | ((gg & 0xF8) << 2) | (bb >> 3)];
                if (g_dither > 0) {
                    int pr = g_palette[base * 3];
                    int pg = g_palette[base * 3 + 1];
                    int pb = g_palette[base * 3 + 2];
                    int dr = rr - pr;
                    int dg = gg - pg;
                    int db = bb - pb;
                    if (dr * dr + dg * dg + db * db > 36) {
                        int bval = bayer4[((dy & 3) << 2) | (dx & 3)];
                        int delta = ((2 * bval - 15) * g_dither) / 16;
                        int r2 = rr + delta; if (r2 < 0) r2 = 0; else if (r2 > 255) r2 = 255;
                        int g2 = gg + delta; if (g2 < 0) g2 = 0; else if (g2 > 255) g2 = 255;
                        int b2 = bb + delta; if (b2 < 0) b2 = 0; else if (b2 > 255) b2 = 255;
                        base = g_lut[((r2 & 0xF8) << 7) | ((g2 & 0xF8) << 2) | (b2 >> 3)];
                    }
                }
                *dst++ = base;
            } else {
                dst[0] = (uint8_t)rr;
                dst[1] = (uint8_t)gg;
                dst[2] = (uint8_t)bb;
                dst += 3;
            }
        }
    }

    int pkt_bytes = 12 + (g_has_palette ? (dstW * dstH) : (dstW * dstH * 3));
    if (write_all(g_frame_fd, g_pkt, pkt_bytes) != 0) {
        InterlockedExchange(&g_quit, 1);
    }
}

void DG_SleepMs(uint32_t ms) {
    Sleep(ms);
}

uint32_t DG_GetTicksMs(void) {
    LARGE_INTEGER now;
    QueryPerformanceCounter(&now);
    return (uint32_t)(((double)(now.QuadPart - g_start_qpc.QuadPart) * 1000.0) * g_inv_qpc_freq);
}

int DG_GetKey(int *pressed, unsigned char *doomKey) {
    int found = 0;
    EnterCriticalSection(&g_key_lock);
    if (g_key_read != g_key_write) {
        unsigned short kd = g_key_queue[g_key_read];
        g_key_read = (g_key_read + 1) % KEYQUEUE_SIZE;
        *pressed = (kd >> 8) & 1;
        *doomKey = (unsigned char)(kd & 0xFF);
        found = 1;
    }
    LeaveCriticalSection(&g_key_lock);
    return found;
}

void DG_SetWindowTitle(const char *title) {
    (void)title;
}

void DG_PlaySfx(const char *name, int volume, int sep, int pitch) {
    if (!name || g_quit) return;
    fprintf(stderr, "SFX %s %d %d %d\n", name, volume, sep, pitch);
}

int main(int argc, char **argv) {
    timeBeginPeriod(1);
    init_qpc();

    char **doom_argv = (char **)malloc(sizeof(char *) * (size_t)(argc + 1));
    int doom_argc = 0;
    const char *palette_path = NULL;

    for (int i = 0; i < argc; i++) {
        if (strcmp(argv[i], "--out-w") == 0 && i + 1 < argc) {
            int v = atoi(argv[++i]);
            if (v >= 4 && v <= DOOMGENERIC_RESX) g_out_w = v;
        } else if (strcmp(argv[i], "--out-h") == 0 && i + 1 < argc) {
            int v = atoi(argv[++i]);
            if (v >= 4 && v <= DOOMGENERIC_RESY) g_out_h = v;
        } else if (strcmp(argv[i], "--palette") == 0 && i + 1 < argc) {
            palette_path = argv[++i];
        } else if (strcmp(argv[i], "--dither") == 0 && i + 1 < argc) {
            int v = atoi(argv[++i]);
            if (v >= 0 && v <= 32) g_dither = v;
        } else if (strcmp(argv[i], "--fps") == 0 && i + 1 < argc) {
            int v = atoi(argv[++i]);
            if (v >= 10 && v <= 240) g_target_fps = v;
        } else if (strcmp(argv[i], "--no-interp") == 0) {
            dg_interp_enabled = 0;
        } else {
            doom_argv[doom_argc++] = argv[i];
        }
    }
    doom_argv[doom_argc] = NULL;

    if (palette_path && load_palette_file(palette_path) != 0) {
        free(doom_argv);
        timeEndPeriod(1);
        return 1;
    }

    g_frame_fd = _dup(_fileno(stdout));
    if (g_frame_fd < 0) {
        fprintf(stderr, "Failed to dup stdout\n");
        free(doom_argv);
        timeEndPeriod(1);
        return 1;
    }
    _setmode(g_frame_fd, _O_BINARY);
    _dup2(_fileno(stderr), _fileno(stdout));
    setvbuf(stderr, NULL, _IONBF, 0);

    InitializeCriticalSection(&g_key_lock);
    uintptr_t th = _beginthreadex(NULL, 0, stdin_reader_thread, NULL, 0, NULL);
    if (th) CloseHandle((HANDLE)th);

    doomgeneric_Create(doom_argc, doom_argv);

    const LONGLONG frame_ticks = (LONGLONG)((double)g_qpc_freq.QuadPart / (double)g_target_fps);
    LARGE_INTEGER next_qpc;
    QueryPerformanceCounter(&next_qpc);
    next_qpc.QuadPart += frame_ticks;

    while (!g_quit) {
        doomgeneric_Tick60();

        LARGE_INTEGER now_qpc;
        QueryPerformanceCounter(&now_qpc);
        if (now_qpc.QuadPart < next_qpc.QuadPart) {
            for (;;) {
                LONGLONG rem_ticks = next_qpc.QuadPart - now_qpc.QuadPart;
                double rem_ms = (double)rem_ticks * 1000.0 * g_inv_qpc_freq;
                if (rem_ms > 2.0) {
                    Sleep(1);
                } else {
                    while (now_qpc.QuadPart < next_qpc.QuadPart) {
                        YieldProcessor();
                        QueryPerformanceCounter(&now_qpc);
                    }
                    break;
                }
                QueryPerformanceCounter(&now_qpc);
            }
            next_qpc.QuadPart += frame_ticks;
        } else {
            next_qpc.QuadPart = now_qpc.QuadPart + frame_ticks;
        }
    }

    free(doom_argv);
    timeEndPeriod(1);
    return 0;
}
