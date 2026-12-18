export interface LicenseDefinition {
  spdx: string;
  name: string;
  summary: string;
  permissions: string[];
  conditions: string[];
  limitations: string[];
  buildText: (year: number, owner: string) => string;
}

export const LICENSE_CATALOG: LicenseDefinition[] = [
  {
    spdx: 'MIT',
    name: 'Licence MIT',
    summary: 'Permissive, courte et largement adoptée. Autorise la réutilisation commerciale et privée avec mention du copyright.',
    permissions: ['Usage commercial', 'Modification', 'Distribution', 'Usage privé'],
    conditions: ['Conserver la licence et la mention de copyright'],
    limitations: ['Aucune responsabilité', 'Aucune garantie'],
    buildText: (year, owner) => `MIT License

Copyright (c) ${year} ${owner}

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
SOFTWARE.`,
  },
  {
    spdx: 'Apache-2.0',
    name: 'Apache License 2.0',
    summary: 'Licence permissive avec concession explicite de droits de brevets et traçabilité des modifications.',
    permissions: ['Usage commercial', 'Modification', 'Distribution', 'Concession de brevets', 'Usage privé'],
    conditions: ['Conserver la licence et le fichier NOTICE', 'Documenter les changements majeurs'],
    limitations: ['Utilisation de marque exclue', 'Aucune responsabilité', 'Aucune garantie'],
    buildText: (year, owner) => `Apache License
Version 2.0, January 2004
http://www.apache.org/licenses/

Copyright ${year} ${owner}

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.`,
  },
  {
    spdx: 'ISC',
    name: 'Licence ISC',
    summary: 'Équivalente simplifiée de la licence MIT, fréquente dans l’écosystème JavaScript et Node.js.',
    permissions: ['Usage commercial', 'Modification', 'Distribution', 'Usage privé'],
    conditions: ['Conserver la licence et la mention de copyright'],
    limitations: ['Aucune responsabilité', 'Aucune garantie'],
    buildText: (year, owner) => `ISC License

Copyright (c) ${year}, ${owner}

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`,
  },
  {
    spdx: 'GPL-3.0',
    name: 'GNU GPL v3.0',
    summary: 'Licence copyleft forte exigeant que toute œuvre dérivée distribuée soit publiée sous la même licence.',
    permissions: ['Usage commercial', 'Modification', 'Distribution', 'Concession de brevets', 'Usage privé'],
    conditions: ['Divulguer le code source', 'Même licence pour les dérivés', 'Documenter les modifications'],
    limitations: ['Aucune responsabilité', 'Aucune garantie'],
    buildText: (year, owner) => `GNU GENERAL PUBLIC LICENSE
Version 3, 29 June 2007

Copyright (C) ${year} ${owner}

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.`,
  },
  {
    spdx: 'BSD-3-Clause',
    name: 'BSD 3-Clause',
    summary: 'Licence permissive proche de MIT avec clause interdisant l’usage du nom de l’auteur à des fins promotionnelles.',
    permissions: ['Usage commercial', 'Modification', 'Distribution', 'Usage privé'],
    conditions: ['Conserver la licence et la mention de copyright'],
    limitations: ['Aucune responsabilité', 'Aucune garantie'],
    buildText: (year, owner) => `BSD 3-Clause License

Copyright (c) ${year}, ${owner}

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED.`,
  },
  {
    spdx: 'Proprietary',
    name: 'Licence propriétaire',
    summary: 'Tous droits réservés. Réservée aux logiciels fermés, clients privés ou distributions sous contrat spécifique.',
    permissions: ['Usage interne ou sous contrat écrit'],
    conditions: ['Accord préalable écrit de l’auteur'],
    limitations: ['Redistribution interdite', 'Modification interdite', 'Rétro-ingénierie interdite'],
    buildText: (year, owner) => `LICENCE PROPRIÉTAIRE — TOUS DROITS RÉSERVÉS

Copyright (c) ${year} ${owner}. Tous droits réservés.

Ce logiciel et la documentation associée sont la propriété exclusive de ${owner}.
Toute copie, modification, redistribution, vente ou exploitation commerciale sans
autorisation écrite préalable est strictement interdite.`,
  },
];

export function getLicenseDefinition(spdx: string): LicenseDefinition | undefined {
  const normalized = spdx.trim().toLowerCase();
  return LICENSE_CATALOG.find(
    (item) =>
      item.spdx.toLowerCase() === normalized ||
      (normalized.includes('mit') && item.spdx === 'MIT') ||
      (normalized.includes('apache') && item.spdx === 'Apache-2.0') ||
      (normalized.includes('gpl-3') && item.spdx === 'GPL-3.0') ||
      (normalized.includes('bsd-3') && item.spdx === 'BSD-3-Clause') ||
      (normalized === 'isc' && item.spdx === 'ISC')
  );
}
