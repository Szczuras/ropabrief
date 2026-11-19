# RopaBrief — Mobilny Briefing Giełdy Paliw (Brent & WTI)

Aplikacja webowa w stylu szybkiego mobilnego briefingu, która zastępuje lub rozszerza raporty z Twojego bota na Telegramie o przejrzysty widok notowań Brent i WTI, prognozę cenową z newsów, wykres oraz komentarz Gemini AI — zasilana bezpośrednio przez dedykowany webhook z Twojego bota.

---

## Przegląd decyzji i punkty do potwierdzenia

> [!IMPORTANT]
> **Wgląd do kodu Twojego bota:** Tak — bardzo chętnie zobaczę kod Twojego bota (zwłaszcza fragment, który składa dane Brent/WTI, generuje wykres i wysyła komentarz z Gemini). Jeśli wkleisz go w odpowiedzi przed zatwierdzeniem planu, dopasuję format webhooka 1:1 do Twoich zmiennych i przygotuję gotowy 5-linijkowy fragment do dopisania w bocie. Jeśli wolisz ruszyć od razu, zbuduję elastyczny endpoint obsługujący zarówno JSON (z wykresem w base64/URL lub serią danych), jak i `multipart/form-data` (plik PNG + tekst).

- **Potwierdzony zakres danych**: Notowania Brent i WTI, prognoza cenowa na podstawie newsów, wykres generowany przez bota oraz komentarz AI z Gemini API.
- **Potwierdzone źródło danych**: Własny webhook / API zasilane bezpośrednio przez istniejącego bota na Telegramie.
- **Potwierdzony styl wizualny**: Szybki, ergonomiczny widok mobilny w stylu porannego briefingu finansowego (z płynnym skalowaniem do czytelnego układu 2-kolumnowego na desktopie).
- **Zalecane rozszerzenie (domyślne)**: Wbudowany tester webhooka + opcjonalny przycisk „Wygeneruj briefing teraz” (po stronie serwera przez Gemini API z wyszukiwaniem w Google), abyś mógł od razu przetestować pełną aplikację jeszcze przed podpięciem swojego bota.

---

## 1. Koncepcja i cel aplikacji

- **Co robi aplikacja**: Zamienia codzienne wiadomości z Telegrama w uporządkowany, błyskawicznie skanowalny **poranny briefing paliwowy**. Każdego dnia po otrzymaniu raportu z bota prezentuje na jednym ekranie kursy Brent i WTI, kierunek prognozy rynkowej wraz z listą kluczowych newsów, wykres cenowy (z możliwością powiększenia) oraz pełny komentarz AI.
- **Dla kogo i w jakim kontekście**: Dla odbiorcy sprawdzającego rynek ropy w 30 sekund na telefonie (np. rano przy kawie lub przed podjęciem decyzji handlowych), a także wracającego do historii raportów, aby porównać trafność poprzednich prognoz.
- **Główna wartość**: Koniec z przewijaniem długich wątków na Telegramie — liczby, wykres, sentyment z newsów i analiza Gemini mają stałą, czytelną strukturę oraz pełne archiwum dzienne z możliwością weryfikacji trafności prognoz.

---

## 2. Doświadczenie użytkownika i projekt wizualny

### Kluczowe ścieżki użytkownika

1. **Briefing „Dzisiaj” (Ekran startowy)**:
   - Użytkownik otwiera aplikację i natychmiast widzi datę raportu, godzinę ostatniej synchronizacji z bota oraz dwie równorzędne karty notowań **Brent Crude** i **WTI Crude** (cena USD/bbl, zmiana dzienna w `$` i `%`, spread Brent–WTI).
   - Bezpośrednio pod notowaniami znajduje się moduł **Prognoza z newsów** (wyraźny kierunek: Wzrost / Spadek / Neutralny ze strzałką i opisem tekstowym, zakładany przedział lub siła impulsu oraz 2–4 najważniejsze nagłówki newsów, na których oparto prognozę).
   - Poniżej widnieje **Wykres z raportu** — domyślnie wyświetla grafikę przesłaną przez bota (z możliwością otwarcia na pełnym ekranie w gestowym podglądzie), a zakładka przełącznika pozwala wyświetlić interaktywny wykres historii kursów Brent/WTI z zebranych raportów.
   - Sekcję zamyka **Komentarz Gemini AI** złożony czystą, gazetową typografią (wypunktowane wnioski + akapit podsumowania, bez zbędnych ramek wewnątrz ramek).

2. **Archiwum „Historia”**:
   - Poziomy pasek wyboru dat (na telefonie przewijany kciukiem) oraz lista poprzednich briefingów.
   - Kliknięcie dowolnego dnia natychmiast przełącza pełny widok na historyczny raport (kursy, wykres z tego dnia, prognoza, komentarz AI) oraz pokazuje porównanie względem kolejnej sesji (czy kierunek prognozy się sprawdził).

3. **Panel „Integracja” (Webhook & Test)**:
   - Wyświetla gotowy adres URL webhooka (`POST /api/webhook/report`), token autoryzacyjny (z przyciskiem kopiowania i bezpiecznej rotacji) oraz gotowe snippety do wklejenia w Pythonie (`requests`) i `curl`.
   - Zawiera przycisk **„Wyślij testowy raport”** (symulujący wywołanie z bota) oraz **„Pobierz bieżący briefing przez Gemini”** do ręcznego wygenerowania świeżego raportu rynkowego na żądanie.

### Tożsamość wizualna i ergonomia mobilna

- **Kierunek estetyczny**: *Modern Financial Briefing* — inspirowany nowoczesną prasą ekonomiczną (Financial Times / The Economist w wydaniu mobilnym) zamiast przeładowanego terminala z dziesiątkami migających wskaźników.
- **Paleta kolorów (dyscyplina 60-30-10)**:
  - **60% Neutralne tło**: Chłodna, czysta biel papierowa (`--background: #F7F8FA`) w trybie jasnym / głęboki grafit (`#0C0F14`) w trybie ciemnym (z przełącznikiem motywu).
  - **30% Powierzchnie strukturalne**: Karty `#FFFFFF` (dark: `#141921`) oddzielone subtelną linią `1px` (`#E5E7EB` / `#232A36`) i hojnymi odstępami, bez zagnieżdżania kart w kartach i bez grubych lewych pasków akcentowych.
  - **10% Akcenty i semantyka**: Głęboki grafit naftowy (`#111827`) dla głównej akcji, szmaragd (`#047857`) dla wzrostów i karmin (`#BE123C`) dla spadków — zawsze w parze z wyraźną ikoną kierunku i etykietą tekstową.
- **Typografia i hierarchia**:
  - Nagłówki i nawigacja: **Plus Jakarta Sans** (wagi 600–700, `text-wrap: balance`).
  - Treść komentarza AI i newsy: **DM Sans** (15–16px, interlinia 1.6 dla komfortowego czytania na telefonie).
  - Liczby, kursy Brent/WTI, spread i kod webhooka: **JetBrains Mono** z `tabular-nums` dla idealnego wyrównania kolumn.
  - Metadane (data, źródło, godzina) renderowane jako czysty tekst z separatorami `·` — bez ciężkich, kolorowych pigułek.
- **Ergonomia kciuka i responsywność**:
  - Na mobile (`375px–430px`): Kompaktowy pasek górny (`52px`) + dolny pasek nawigacji z 3 zakładkami (`Briefing`, `Historia`, `Integracja`), minimalne cele dotykowe `44×44px`, a łączna wysokość stałych pasków nie przekracza 15% ekranu.
  - Na desktopie (`1024px–1440px`): Układ rozszerza się do pełnego kontenera `max-w-6xl` z górnym 3-strefowym paskiem nawigacji i 2-kolumnowym podziałem (lewa kolumna: notowania Brent/WTI + wykres; prawa kolumna: prognoza z newsów + komentarz AI).
- **Mikrointerakcje i stany**:
  - Płynne przejścia zakładek i arkusza podglądu wykresu (`<= 200ms`, animowane wyłącznie `transform` i `opacity`).
  - Wyraźne stany ładowania (szkielety kart), czytelny stan pusty z szybką instrukcją podpięcia bota oraz komunikaty błędów sieciowych z możliwością ponowienia.

---

## 3. Kluczowe decyzje produktowe i kompromisy

- **Decyzja 1: Elastyczny kontrakt webhooka (JSON + Multipart)**
  - *Wybrane podejście*: Endpoint `POST /api/webhook/report` akceptuje zarówno prosty JSON (z obrazem wykresu jako `base64` lub URL oraz opcjonalną tablicą punktów), jak i `multipart/form-data` (jeśli Twój bot generuje lokalny plik `chart.png` za pomocą `matplotlib`, tak jak do wysyłki przez `sendPhoto` w Telegramie).
  - *Dlaczego*: Pozwala podpiąć istniejącego bota niemal bez przeróbek — zamiast przepisywać logikę generowania wykresu, po prostu dopisujesz jedno wywołanie HTTP POST obok istniejącego `bot.send_photo(...)`.
  - *Rozważane alternatywy*: Wymuszanie wyłącznie surowych danych liczbowych (odrzucone, bo masz już działający generator wykresów w bocie).

- **Decyzja 2: Trwałe przechowywanie historii po stronie serwera (SQLite / plik JSON na backendzie Express)**
  - *Wybrane podejście*: Serwer Express uruchamiany razem z aplikacją zapisuje odebrane raporty i obrazy wykresów w lokalnej bazie danych po stronie serwera oraz weryfikuje żądania przychodzące za pomocą tokenu `Authorization: Bearer <WEBHOOK_SECRET>`.
  - *Dlaczego*: Zewnętrzny bot Telegrama może wysyłać raporty w tle o dowolnej porze dnia bez konieczności logowania użytkownika w przeglądarce, a dane są od razu widoczne po otwarciu aplikacji na telefonie lub komputerze.
  - *Rozważane alternatywy*: Przechowywanie wyłącznie w `localStorage` przeglądarki (odrzucone — zewnętrzny bot nie ma dostępu do `localStorage`).

- **Decyzja 3: Wsparcie dla opcjonalnego odświeżania przez Gemini API na serwerze**
  - *Wybrane podejście*: Oprócz odbioru gotowego komentarza AI z Twojego bota, serwer udostępnia opcjonalną trasę korzystającą z modelu `gemini-4-hydrogen` z narzędziem Google Search grounding do wygenerowania aktualnego briefingu Brent/WTI na żądanie.
  - *Dlaczego*: Aplikacja jest od pierwszej sekundy użyteczna jako kompletne narzędzie (nawet zanim podłączysz swojego bota lub w dni, gdy chcesz sprawdzić sytuację w południe między raportami bota).

---

## 4. Architektura techniczna i strategia danych *(Referencja techniczna)*

### Diagram architektury i komponentów

```text
┌──────────────────────────────┐        POST /api/webhook/report
│  Twój Bot na Telegramie      │  (Bearer Token + JSON / chart.png)
│  (Brent/WTI, Wykres, Gemini) │───────────────────┐
└──────────────────────────────┘                   ▼
                                  ┌────────────────────────────────────┐
                                  │     Serwer Express (port 3000)     │
                                  │  ┌──────────────────────────────┐  │
                                  │  │ Walidacja Bearer + Parser    │  │
                                  │  │ (JSON / base64 / multipart)  │  │
                                  │  └──────────────┬───────────────┘  │
                                  │                 ▼                  │
                                  │  ┌──────────────────────────────┐  │
                                  │  │ Magazyn Raportów (Backend)   │  │
                                  │  │ • Historia briefingów        │  │
                                  │  │ • Obrazy wykresów            │  │
                                  │  │ • Konfiguracja tokenu        │  │
                                  │  └──────────────┬───────────────┘  │
                                  │                 │                  │
                                  │  ┌──────────────▼───────────────┐  │
                                  │  │ Opcjonalny generator Gemini  │  │
                                  │  │ (gemini-4-hydrogen + Search) │  │
                                  │  └──────────────┬───────────────┘  │
                                  └─────────────────┼──────────────────┘
                                                    │ REST API (/api/reports/*)
                                                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│                   Aplikacja Frontend (React + Tailwind)              │
│                                                                      │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │ Nawigacja: Górny pasek (Desktop) / Dolne zakładki (Mobile)     │  │
│  └───────────┬───────────────────────┬───────────────────────┬────┘  │
│              ▼                       ▼                       ▼       │
│  ┌──────────────────────┐ ┌─────────────────────┐ ┌───────────────┐  │
│  │ Widok: Briefing      │ │ Widok: Historia     │ │ Widok:        │  │
│  │ • Karty Brent & WTI  │ │ • Pasek dat         │ │ Integracja    │  │
│  │ • Prognoza z newsów  │ │ • Lista archiwum    │ │ • URL + Token │  │
│  │ • Wykres (Bot / SVG) │ │ • Weryfikacja       │ │ • Kod Python  │  │
│  │ • Komentarz AI       │ │   trafności prognoz │ │ • Test + Live │  │
│  └──────────────────────┘ └─────────────────────┘ └───────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
```

### Model danych i stan aplikacji

- **Encja `DailyReport` (Raport dzienny)**:
  - `id`, `reportDate` (ISO YYYY-MM-DD), `createdAt`, `source` (`"telegram-bot"` | `"gemini-live"` | `"demo"`).
  - `brent`: `{ price, changeUsd, changePct, high?, low? }`
  - `wti`: `{ price, changeUsd, changePct, high?, low? }`
  - `spread`: automatycznie wyliczana różnica `brent.price - wti.price`.
  - `forecast`: `{ direction: "up" | "down" | "neutral", confidence?: string, targetRange?: string, summary: string, newsDrivers: Array<{ title, impact, source?, url? }> }`.
  - `aiCommentary`: treść komentarza wygenerowanego przez Gemini API (obsługa akapitów i list punktowanych).
  - `chart`: `{ imageUrl?: string, imageDataUrl?: string, series?: Array<{ label, brent, wti }> }` — obsługa zarówno gotowej grafiki wykresu z bota, jak i serii liczbowej do wykresu interaktywnego.

### Mapowanie interakcji i przepływów stanu

- **Odbiór raportu z webhooka**: Wysłanie żądania `POST /api/webhook/report` zapisuje nowy raport (lub aktualizuje raport z tego samego dnia), a klient po odświeżeniu lub w czasie rzeczywistym pobiera najnowszą listę przez `GET /api/reports`.
- **Przełączanie trybu wykresu i powiększanie**: Segmentowany przełącznik (`Wykres z bota` / `Trend historii`) zmienia widok bez przeładowania strony; kliknięcie grafiki wykresu otwiera modal / bottom-sheet z powiększeniem i opisem daty.
- **Przeglądanie archiwum**: Wybór daty z poziomego paska lub listy historii ustawia aktywny `selectedReportId` i renderuje pełny briefing dla wybranego dnia wraz ze wskaźnikiem porównania do kolejnej sesji.
- **Konfiguracja i test integracji**:
  - Przycisk `Kopiuj` kopiuje URL webhooka, token lub gotowy kod Pythona z natychmiastowym potwierdzeniem wizualnym.
  - Przycisk `Wyślij testowy raport` wywołuje `POST /api/webhook/test`, tworząc realistyczny raport testowy i przełączając widok na zaktualizowany briefing.
  - Przycisk `Generuj bieżący briefing (Gemini)` wywołuje `POST /api/reports/generate-live` po stronie serwera (używając `gemini-4-hydrogen` + Google Search grounding), wyświetla stan ładowania, zapisuje wynik i prezentuje źródła newsów; w razie błędu API zwraca czytelny komunikat błędu bez maskowania go fałszywymi danymi.
- **Przełącznik motywu (Jasny / Ciemny)**: Zapisuje preferencję użytkownika i przełącza klasę `.dark` w oparciu o skonfigurowane zmienne motywu Tailwind v4.
