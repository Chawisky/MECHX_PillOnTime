# Pill on time – Candy/pills dispenser robot

MECHX Mechatronics project, group 3: Alice Belleflamme, Bastien Degruson, Pierre Duquet, Dina El Khalloufi, Emilien Lelièvre, Tania Verdaguer Girones.

A dispenser with three bins (A, B, C). Stepper motors drop the pills one at a time, an IR sensor checks each one, and a web app manages the schedule, the stock and the history. The report describes the design in full; this repository holds the files behind it.

## Repository organisation

| Folder | Content |
|---|---|
| [Code/App/](Code/App/) | Web application "Pill on time": Node.js server (`backend/`), React interface (`frontend/`) and logic shared by both (`shared/`). Setup guide in [Code/App/README.md](Code/App/README.md) (French) |
| [Code/Arduino/](Code/Arduino/) | Microcontroller code: `esp32_wifi/` (ESP32: dispensing, pill check, stock, Wi-Fi), `uno_menu/` (Arduino Uno: LCD menu and rotary encoder), `tests/` (hardware test sketches) |
| [CAD/](CAD/) | SolidWorks parts and assembly of the prototype |
| [Documentation/](Documentation/) | Communication protocol (`Protocol/`), flow and block diagrams (`Diagrams/`), wiring schematics (`Schematics/`), logo, and the technical documentation of the software (French PDF) |

## Running the code

- App: `cd Code/App`, `npm install`, then `npm run dev`. It works with a simulated ESP32, so no hardware is needed.
- Firmware: open the `.ino` files in the Arduino IDE. For the ESP32, copy `secrets.example.h` to `secrets.h` and fill in the Wi-Fi credentials.

Passwords and keys are not in the repository: `.env` and `secrets.h` stay local and are listed in `.gitignore`.
