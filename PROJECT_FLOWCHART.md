# ContextGate — Project Flowchart

```mermaid
flowchart TD
    A["1. Ide & validasi masalah<br/>Price trigger saja tidak cukup"] --> B["2. Prototipe lokal<br/>CoinGecko + Jupiter + evaluator"]
    B --> C["3. Tes & bukti<br/>Unit test 4/4<br/>READY / WAIT / BLOCKED<br/>Screenshot + README"]
    C --> D{"Lanjut ikut<br/>Superteam?"}
    D -- "Tidak" --> E["Arsipkan prototipe<br/>Project selesai di tahap lokal"]
    D -- "Ya" --> F["4. Klaim API CoinGecko<br/>Batas: 12 Des 23:59 UTC<br/>Perlu persetujuan user"]
    F --> G["5. Finalisasi produk<br/>UX, error handling, rate limit<br/>Cek keamanan & secret"]
    G --> H["6. Repo GitHub publik<br/>Selesai"]
    G --> I["7. Deploy demo online di Vercel<br/>Selesai"]
    H --> J["8. QA demo publik<br/>READY / WAIT / BLOCKED<br/>Mobile + attribution"]
    I --> J
    J --> K{"Lolos QA?"}
    K -- "Tidak" --> L["Perbaiki masalah"]
    L --> J
    K -- "Ya" --> M["9. Video demo maks. 3 menit<br/>+ teks submission"]
    M --> N["10. Review final<br/>Persetujuan user"]
    N --> O["11. Submit Superteam<br/>Batas: 16 Des 06:59 WIB"]
    O --> P["12. Pantau pengumuman<br/>22 Des 2026"]

    classDef done fill:#123b30,stroke:#35e0a1,color:#eafff7;
    classDef next fill:#102a3a,stroke:#67c7ff,color:#eafff7;
    classDef approval fill:#3a2d10,stroke:#ffca66,color:#fff7e0;
    classDef decision fill:#241a3a,stroke:#b79cff,color:#f3efff;
    classDef final fill:#3a1714,stroke:#ff7b72,color:#ffeceb;

    class A,B,C done;
    class G,J,L,M,P next;
    class F,H,I,N approval;
    class D,K decision;
    class E,O final;
```

## Status saat ini

- Selesai: ide, prototipe lokal, tes, screenshot, README, checklist, keputusan lanjut, dan finalisasi produk lokal.
- Klaim API CoinGecko sudah disubmit pada 2026-12-08; detail akses akan dikirim ke email user.
- Repo GitHub publik selesai: https://github.com/kepesengbanget/contextgate
- Render terblokir karena mewajibkan kartu untuk plan Free; user memilih Vercel.
- Demo live: https://contextgate-green.vercel.app
- Berikutnya: video demo dan final review sebelum submit Superteam.
- Setelah itu: QA demo publik, video, review final, lalu submit.
