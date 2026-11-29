import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { CompanyService } from '../../core/company/company.service';

export interface AbsenceType {
  code: string;
  name: string;
}

export interface EmployeeAbsence {
  id: string;
  employee: string;
  absence_type: string;
  start_date: string;
  end_date: string;
  notes: string | null;
}

export type AbsencePayload = Omit<EmployeeAbsence, 'id'>;

@Injectable({ providedIn: 'root' })
export class AbsencesService {
  private readonly http = inject(HttpClient);
  private readonly company = inject(CompanyService);

  types() {
    return this.http.get<AbsenceType[]>(this.company.buildInstallationApiUrl('absence-types'));
  }

  list(start: string, end: string) {
    const params = new HttpParams().set('start', start).set('end', end);
    return this.http.get<EmployeeAbsence[]>(this.company.buildInstallationApiUrl('absences'), { params });
  }

  create(payload: AbsencePayload) {
    return this.http.post<EmployeeAbsence>(this.company.buildInstallationApiUrl('absences'), payload);
  }

  update(id: string, payload: AbsencePayload) {
    return this.http.put<EmployeeAbsence>(this.company.buildInstallationResourceUrl('absences', id), payload);
  }

  delete(id: string) {
    return this.http.delete<void>(this.company.buildInstallationResourceUrl('absences', id));
  }
}
