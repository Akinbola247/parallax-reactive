## Observer clock

| Stage | n | p50 (ms) | p95 (ms) | max (ms) | min (ms) |
|---|---:|---:|---:|---:|---:|
| Shock sent → Base receipt seen | 40 | 1,053 | 1,341 | 1,968 | 967 |
| Base receipt seen → Lasna `ReferenceForwarded` seen | 40 | 1,835 | 2,167 | 2,808 | 1,303 |
| Lasna log seen → Unichain `ReferenceUpdated` seen | 40 | 2,178 | 2,764 | 3,145 | 402 |
| **Full loop: Base receipt seen → Unichain callback seen** | 40 | 4,044 | 4,563 | 4,950 | 2,493 |
| Shock sent → Unichain callback seen | 40 | 5,103 | 5,634 | 6,151 | 3,979 |

## Chain clock

| Stage | n | p50 (ms) | p95 (ms) | max (ms) | min (ms) |
|---|---:|---:|---:|---:|---:|
| Base block time (ms) → Lasna block time | 40 | -1,000 | -400 | 0 | -2,000 |
| Lasna block time → Unichain block time | 40 | 3,000 | 3,000 | 3,000 | 2,000 |
| **Full loop: Base block time → Unichain block time** | 40 | 1,800 | 2,600 | 2,600 | 1,000 |
