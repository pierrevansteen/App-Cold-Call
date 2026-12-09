# Mentions de logiciels tiers

## wacrm

Le module WhatsApp Business (`web/src/lib/whatsapp/`) reprend et adapte des parties de **wacrm** (https://github.com/ArnasDon/wacrm) :
client de l'API Cloud de Meta, vérification des webhooks, chiffrement des jetons, principe de l'agent de réponse automatique
(passage à un humain, plafond de réponses par conversation). Le code a été réécrit pour l'architecture de FLUGIA Appels
(espaces, prospects Recrutement et Maps, interface en français).

```
MIT License

Copyright (c) 2026 Arnas Donauskas

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
