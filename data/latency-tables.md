## Observer clock

| Stage | n | p50 (ms) | p95 (ms) | max (ms) | min (ms) |
|---|---:|---:|---:|---:|---:|
| Shock sent → Base receipt seen | 3 | 11 | 26 | 26 | 8 |
| Base receipt seen → Lasna `ReferenceForwarded` seen | 3 | 2,978 | 3,040 | 3,040 | 2,000 |
| Lasna log seen → Unichain `ReferenceUpdated` seen | 3 | 1 | 2 | 2 | 1 |
| **Full loop: Base receipt seen → Unichain callback seen** | 3 | 2,979 | 3,042 | 3,042 | 2,001 |
| Shock sent → Unichain callback seen | 3 | 2,990 | 3,050 | 3,050 | 2,027 |

## Chain clock

| Stage | n | p50 (ms) | p95 (ms) | max (ms) | min (ms) |
|---|---:|---:|---:|---:|---:|
| Base block time (ms) → Lasna block time | 3 | 1,000 | 1,000 | 1,000 | 0 |
| Lasna block time → Unichain block time | 3 | 0 | 0 | 0 | 0 |
| **Full loop: Base block time → Unichain block time** | 3 | 1,000 | 1,000 | 1,000 | 0 |
