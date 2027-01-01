# Airport lights: how the glows are drawn

Measured 2026-12-17 in a solo Studio playtest of NEW MAP (placeId 110449973897299): 2,042 tagged lamps, night,
camera circling the airport 9,000 studs out every frame, map and triangle terrain removed on the client so only the
glows render. Device Simulator iPhone 16 (733x392 viewport), play quality 10; the simulator does not slow the CPU or
GPU, so these are desktop speeds. 6 rounds of 15 s per method, alternating; ms per frame; 1% low is the mean of the
slowest 1% of frames, 1% high of the fastest.

| method                                         | frame 1% low / avg / 1% high | round avgs  | render CPU | Luau avg / 1% low | drawn |
|------------------------------------------------|------------------------------|-------------|------------|-------------------|-------|
| nothing drawn                                  | 35.1 / 16.5 / 14.5           | 15.7 - 17.6 | 12.8       | -                 | 0     |
| screen space, one ScreenGui of labels          | 37.6 / 20.0 / 16.7           | 19.2 - 21.1 | 13.5       | 1.45 / 4.49       | 462   |
| BillboardGui per lamp, off when facing away    | 40.9 / 19.4 / 16.0           | 18.5 - 20.7 | 14.7       | 0.13 / 0.49       | 498   |
| BillboardGui per lamp, off unless on screen    | 49.4 / 20.1 / 16.2           | 18.6 - 22.4 | 14.8       | 0.61 / 1.88       | 467   |
| 500 BillboardGuis re-pointed to visible lamps  | 43.6 / 19.0 / 16.2           | 18.3 - 19.9 | 14.0       | 0.67 / 1.74       | 393   |

- Average frame time is a tie: every method adds 2.5-3.6 ms, and the differences between methods are smaller than
  the spread between rounds of one method. Shorter runs (3 rounds of 5 s) had put billboards ahead by up to 4 ms;
  that did not hold.
- Screen space has the best 1% low and the lowest render CPU; every billboard variant costs 0.5-1.3 ms more there.
- Billboards use far less Luau (0.13-0.67 ms against 1.45 ms), the one difference likely to grow on a slow phone.
  Not measured on a phone.
- The re-pointed pool changed the Adornee of about 2 billboards a frame, and drew about 15% fewer glows than the
  others, which flatters its average.
- Memory, `Stats.GetMemoryUsageMbForTag` (Instances + Gui + LuaHeap + Signals), mean of 3 builds: a BillboardGui and
  ImageLabel per lamp +9.5 MB (4,084 instances, about 4.6 KB a lamp); a pool of 600 ScreenGui labels +1.0 MB. A
  500-billboard pool extrapolates to about 2.3 MB, not measured.
- Billboards with `AlwaysOnTop` off are hidden behind terrain and buildings; screen-space glows are not.

Screen space was equal on average, with the best slowest frames and the least render CPU and memory, but it cannot be
hidden by the world. This pool is closest to the re-pointed pool above, moving attachments instead of Adornee; it
has not been measured itself.
