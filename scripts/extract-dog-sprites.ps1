param(
    [string]$SamoyedSheet    = "",
    [string]$ShibaSheet      = "",
    [string]$CorgiSheet      = "",
    [string]$ShibaBlackSheet = "",
    [string]$GoldenSheet     = "",
    [switch]$FlipCorgiWalk,
    [switch]$FlipShibaBlackWalk,
    [switch]$FlipGoldenWalk,
    [switch]$FlipShibaWalk,
    [switch]$FlipSamoyedWalk,
    [switch]$TintGoldenFromSamoyed,
    [string]$OutRoot         = "C:\Users\thien\dev\windows-notch-cat\public\sprites"
)

Add-Type -AssemblyName System.Drawing
$code = @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class SpriteExtractor {
    public static void Extract(string srcPath, int rx, int ry, int rw, int rh, string outPath, bool flipX) {
        using (var full = new Bitmap(srcPath)) {
            int x0 = Math.Max(0, rx);
            int y0 = Math.Max(0, ry);
            int w = Math.Min(rw, full.Width - x0);
            int h = Math.Min(rh, full.Height - y0);
            if (w <= 4 || h <= 4) throw new ArgumentException("Invalid crop rect");

            using (var crop = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
                using (var g = Graphics.FromImage(crop)) {
                    g.DrawImage(full, new Rectangle(0, 0, w, h), new Rectangle(x0, y0, w, h), GraphicsUnit.Pixel);
                }

                var rect = new Rectangle(0, 0, w, h);
                var data = crop.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
                int stride = data.Stride;
                byte[] buf = new byte[stride * h];
                Marshal.Copy(data.Scan0, buf, 0, buf.Length);

                // 1. Sample 4 corner 6x6 patches to estimate background RGB
                double sumR = 0, sumG = 0, sumB = 0;
                int cnt = 0;
                int patch = Math.Min(6, Math.Min(w, h) / 4);
                int[,] corners = { {0, 0}, {w - patch, 0}, {0, h - patch}, {w - patch, h - patch} };
                for (int c = 0; c < 4; c++) {
                    for (int py = corners[c,1]; py < corners[c,1] + patch; py++) {
                        for (int px = corners[c,0]; px < corners[c,0] + patch; px++) {
                            int idx = py * stride + px * 4;
                            sumB += buf[idx];
                            sumG += buf[idx + 1];
                            sumR += buf[idx + 2];
                            cnt++;
                        }
                    }
                }
                double bgR = sumR / cnt, bgG = sumG / cnt, bgB = sumB / cnt;
                bool bgIsSkyBlue = (bgB - bgR) > 14.0;

                Func<int, double> distToBg = (idx) => {
                    double db = buf[idx] - bgB;
                    double dg = buf[idx + 1] - bgG;
                    double dr = buf[idx + 2] - bgR;
                    return Math.Sqrt(dr * dr + dg * dg + db * db);
                };

                // 2. 8-connected BFS flood fill strictly from the 4 edges of the crop
                //    Because chibi outlines are dark & closed, pure white interior fur stays intact!
                bool[] bgMask = new bool[w * h];
                var q = new Queue<int>();
                const double FLOOD_THR = 48.0;

                Action<int, int> trySeed = (px, py) => {
                    int p = py * w + px;
                    if (!bgMask[p] && distToBg(py * stride + px * 4) < FLOOD_THR) {
                        bgMask[p] = true;
                        q.Enqueue(p);
                    }
                };
                for (int x = 0; x < w; x++) { trySeed(x, 0); trySeed(x, h - 1); }
                for (int y = 0; y < h; y++) { trySeed(0, y); trySeed(w - 1, y); }

                int[] dx = { -1, 0, 1, -1, 1, -1, 0, 1 };
                int[] dy = { -1, -1, -1, 0, 0, 1, 1, 1 };
                while (q.Count > 0) {
                    int p = q.Dequeue();
                    int cx = p % w;
                    int cy = p / w;
                    for (int k = 0; k < 8; k++) {
                        int nx = cx + dx[k];
                        int ny = cy + dy[k];
                        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                        int np = ny * w + nx;
                        if (bgMask[np]) continue;
                        if (distToBg(ny * stride + nx * 4) < FLOOD_THR) {
                            bgMask[np] = true;
                            q.Enqueue(np);
                        }
                    }
                }

                // 2b. Also mark enclosed sky-blue holes & pale blue ground-shadow ovals
                //     (DogSpriteRenderer draws its own dynamic ground contact shadow).
                //     Keep threshold strict against cool-tinted white fur JPEG blocks.
                if (bgIsSkyBlue) {
                    for (int y = 0; y < h; y++) {
                        bool inShadowBand = y > (int)(h * 0.72);
                        for (int x = 0; x < w; x++) {
                            int p = y * w + x;
                            if (bgMask[p]) continue;
                            int idx = y * stride + x * 4;
                            int b = buf[idx];
                            int g2 = buf[idx + 1];
                            int r = buf[idx + 2];
                            int br = b - r;
                            if (inShadowBand) {
                                if (distToBg(idx) < 82.0 && br >= 12 && b > 150 && g2 > 150) {
                                    bgMask[p] = true;
                                }
                            } else {
                                if (distToBg(idx) < 42.0 && br >= 20 && b > 190 && g2 > 190) {
                                    bgMask[p] = true;
                                }
                            }
                        }
                    }
                }

                // 3. Apply transparency + edge de-fringing within 2px of exterior background
                int minX = w, minY = h, maxX = 0, maxY = 0;
                for (int y = 0; y < h; y++) {
                    for (int x = 0; x < w; x++) {
                        int p = y * w + x;
                        int idx = y * stride + x * 4;
                        if (bgMask[p]) {
                            buf[idx + 3] = 0;
                            continue;
                        }
                        bool nearBg = false;
                        for (int oy = -2; oy <= 2 && !nearBg; oy++) {
                            int ny = y + oy;
                            if (ny < 0 || ny >= h) continue;
                            for (int ox = -2; ox <= 2; ox++) {
                                int nx = x + ox;
                                if (nx < 0 || nx >= w) continue;
                                if (bgMask[ny * w + nx]) { nearBg = true; break; }
                            }
                        }
                        if (nearBg) {
                            double d = distToBg(idx);
                            if (d < 108.0) {
                                double a = (d - 22.0) / 86.0;
                                if (a < 0) a = 0;
                                if (a > 1) a = 1;
                                double denom = Math.Max(a, 0.25);
                                double b = (buf[idx] - bgB * (1.0 - a)) / denom;
                                double g2 = (buf[idx + 1] - bgG * (1.0 - a)) / denom;
                                double r = (buf[idx + 2] - bgR * (1.0 - a)) / denom;
                                buf[idx]     = (byte)Math.Max(0, Math.Min(255, b));
                                buf[idx + 1] = (byte)Math.Max(0, Math.Min(255, g2));
                                buf[idx + 2] = (byte)Math.Max(0, Math.Min(255, r));
                                buf[idx + 3] = (byte)Math.Round(a * 255.0);
                            }
                        }
                        if (buf[idx + 3] > 20) {
                            if (x < minX) minX = x;
                            if (y < minY) minY = y;
                            if (x > maxX) maxX = x;
                            if (y > maxY) maxY = y;
                        }
                    }
                }

                Marshal.Copy(buf, 0, data.Scan0, buf.Length);
                crop.UnlockBits(data);

                // 4. Trim & center horizontally in a 256x256 RGBA canvas, feet anchored near y=242
                if (maxX <= minX || maxY <= minY) {
                    minX = 0; minY = 0; maxX = w - 1; maxY = h - 1;
                }
                int tw = maxX - minX + 1;
                int th = maxY - minY + 1;
                double sc = 216.0 / Math.Max(tw, th);
                int dw = Math.Max(1, (int)Math.Round(tw * sc));
                int dh = Math.Max(1, (int)Math.Round(th * sc));
                int dxOut = (256 - dw) / 2;
                int dyOut = 242 - dh;
                if (dyOut < 8) dyOut = (256 - dh) / 2;

                using (var canvas = new Bitmap(256, 256, PixelFormat.Format32bppArgb)) {
                    using (var g = Graphics.FromImage(canvas)) {
                        g.Clear(Color.Transparent);
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.SmoothingMode = SmoothingMode.HighQuality;
                        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                        g.DrawImage(crop, new Rectangle(dxOut, dyOut, dw, dh), new Rectangle(minX, minY, tw, th), GraphicsUnit.Pixel);
                    }
                    if (flipX) {
                        canvas.RotateFlip(RotateFlipType.RotateNoneFlipX);
                    }
                    System.IO.Directory.CreateDirectory(System.IO.Path.GetDirectoryName(outPath));
                    canvas.Save(outPath, ImageFormat.Png);
                }
                Console.WriteLine(string.Format("OK {0} (trim {1}x{2} -> {3}x{4}, bg={5:0},{6:0},{7:0}, flip={8})", outPath, tw, th, dw, dh, bgR, bgG, bgB, flipX));
            }
        }
    }

    private static double Clamp01(double v) {
        return v < 0.0 ? 0.0 : (v > 1.0 ? 1.0 : v);
    }

    public static void TintWhiteToHoneyCream(string srcDir, string dstDir) {
        System.IO.Directory.CreateDirectory(dstDir);
        string[] poses = { "sit.png", "rest.png", "walk_a.png", "wave.png" };
        foreach (string pose in poses) {
            string srcPath = System.IO.Path.Combine(srcDir, pose);
            if (!System.IO.File.Exists(srcPath)) continue;
            string outPath = System.IO.Path.Combine(dstDir, pose);
            using (var bmp = new Bitmap(srcPath)) {
                var rect = new Rectangle(0, 0, bmp.Width, bmp.Height);
                var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
                int stride = data.Stride;
                byte[] buf = new byte[stride * bmp.Height];
                Marshal.Copy(data.Scan0, buf, 0, buf.Length);
                for (int y = 0; y < bmp.Height; y++) {
                    for (int x = 0; x < bmp.Width; x++) {
                        int idx = y * stride + x * 4;
                        byte a = buf[idx + 3];
                        if (a == 0) continue;
                        double b = buf[idx];
                        double g = buf[idx + 1];
                        double r = buf[idx + 2];
                        double lum = Math.Min(r, Math.Min(g, b));
                        double pink = r - g;
                        double w = Clamp01((lum - 115.0) / 95.0) * Clamp01(1.0 - (pink - 10.0) / 22.0);
                        if (w > 0.001) {
                            double nr = r * (1.0 - w) + (r * 0.99) * w;
                            double ng = g * (1.0 - w) + (g * 0.87) * w;
                            double nb = b * (1.0 - w) + (b * 0.62) * w;
                            buf[idx]     = (byte)Math.Max(0, Math.Min(255, Math.Round(nb)));
                            buf[idx + 1] = (byte)Math.Max(0, Math.Min(255, Math.Round(ng)));
                            buf[idx + 2] = (byte)Math.Max(0, Math.Min(255, Math.Round(nr)));
                        }
                    }
                }
                Marshal.Copy(buf, 0, data.Scan0, buf.Length);
                bmp.UnlockBits(data);
                bmp.Save(outPath, ImageFormat.Png);
                Console.WriteLine("OK " + outPath + " (honey-cream tint)");
            }
        }
    }
}
'@
Add-Type -TypeDefinition $code -ReferencedAssemblies "System.Drawing"

function Extract-Sheet([string]$Path, [string]$Breed, [bool]$FlipWalk) {
    if (-not $Path -or -not (Test-Path $Path)) { return }
    $img = [System.Drawing.Bitmap]::FromFile($Path)
    $hw = [int]($img.Width / 2)
    $hh = [int]($img.Height / 2)
    $img.Dispose()
    [SpriteExtractor]::Extract($Path, 0,   0,   $hw, $hh, "$OutRoot\$Breed\sit.png",    $false)
    [SpriteExtractor]::Extract($Path, $hw, 0,   $hw, $hh, "$OutRoot\$Breed\rest.png",   $false)
    [SpriteExtractor]::Extract($Path, 0,   $hh, $hw, $hh, "$OutRoot\$Breed\walk_a.png", $FlipWalk)
    [SpriteExtractor]::Extract($Path, $hw, $hh, $hw, $hh, "$OutRoot\$Breed\wave.png",   $false)
}

Extract-Sheet $SamoyedSheet    "samoyed"     $FlipSamoyedWalk.IsPresent
Extract-Sheet $ShibaSheet      "shiba"       $FlipShibaWalk.IsPresent
Extract-Sheet $CorgiSheet      "corgi"       $FlipCorgiWalk.IsPresent
Extract-Sheet $ShibaBlackSheet "shiba_black" $FlipShibaBlackWalk.IsPresent
Extract-Sheet $GoldenSheet     "golden"      $FlipGoldenWalk.IsPresent

if ($TintGoldenFromSamoyed.IsPresent) {
    [SpriteExtractor]::TintWhiteToHoneyCream("$OutRoot\samoyed", "$OutRoot\golden")
}
