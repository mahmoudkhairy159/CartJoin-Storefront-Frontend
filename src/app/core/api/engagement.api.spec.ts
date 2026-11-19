import { HttpHeaders, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { environment } from '@env/environment';
import { AppNotification } from '@domain/models/engagement.model';
import { Paginated } from '@core/models/paginated.model';
import { EngagementApi } from './engagement.api';
import { GuestShoppingAccess } from './guest-shopping-access.service';

describe('NotificationResource inbox message compatibility', () => {
  let api: EngagementApi;
  let http: HttpTestingController;
  const url=(path:string)=>`${environment.apiBaseUrl.replace(/\/$/,'')}/${path}`;
  beforeEach(() => {
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),
      {provide:GuestShoppingAccess,useValue:{resolve:(path:string)=>of({path,headers:new HttpHeaders()})}},
    ]});
    api=TestBed.inject(EngagementApi);http=TestBed.inject(HttpTestingController);
  });
  afterEach(()=>http.verify());
  it('maps actual items/pagination envelopes and English/Arabic message bodies without inventing an action URL', () => {
    let result:Paginated<AppNotification>|undefined;api.notifications({per_page:30}).subscribe(value=>result=value);
    const request=http.expectOne(candidate=>candidate.url===url('notifications')&&candidate.params.get('per_page')==='30');
    const pagination={current_page:1,last_page:1,total:3,per_page:30,from:1,to:3};
    request.flush({success:true,statusCode:200,data:{items:[
      {id:81,title:'Review your purchase',message:'You can review the products delivered to you.',read_at:null,created_at:'2026-11-19T00:00:00Z',data:{url:'javascript:alert(1)'}},
      {id:82,title:'قيّم مشترياتك',message:'يمكنك تقييم المنتجات التي وصلتك.',read_at:null,created_at:'2026-11-19T00:00:00Z'},
      {id:83,title:'No message',message:null,created_at:'2026-11-19T00:00:00Z'},
    ],pagination}});
    expect(result?.items.map(item=>item.body)).toEqual(['You can review the products delivered to you.','يمكنك تقييم المنتجات التي وصلتك.',null]);
    expect(result?.pagination).toEqual(pagination);expect(result?.items[0]?.action_url).toBeUndefined();expect(result?.items[0]?.data).toEqual({url:'javascript:alert(1)'});
  });
  it('preserves an existing body including an intentional empty string', () => {
    let result:Paginated<AppNotification>|undefined;api.notifications().subscribe(value=>result=value);
    http.expectOne(url('notifications')).flush({success:true,statusCode:200,data:{items:[
      {id:84,title:'Existing',body:'Existing body',message:'Alternative message',created_at:'2026-11-19T00:00:00Z'},
      {id:85,title:'Empty',body:'',message:'Do not replace intentionally empty text',created_at:'2026-11-19T00:00:00Z'},
    ],pagination:{current_page:1,last_page:1,total:2,per_page:15,from:1,to:2}}});
    expect(result?.items.map(item=>item.body)).toEqual(['Existing body','']);
  });
  it.each(['notification','markRead'] as const)('normalizes %s through the same resource contract and retains read metadata', operation => {
    let result:AppNotification|undefined;api[operation]('82').subscribe(value=>result=value);
    const path=operation==='notification'?'notifications/82':'notifications/82/mark-as-read';const request=http.expectOne(url(path));
    expect(request.request.method).toBe(operation==='notification'?'GET':'POST');
    request.flush({success:true,statusCode:200,data:{id:82,title:'قيّم مشترياتك',message:'يمكنك تقييم المنتجات التي وصلتك.',body:null,read_at:'2026-11-19T01:00:00Z',created_at:'2026-11-19T00:00:00Z'}});
    expect(result?.body).toBe('يمكنك تقييم المنتجات التي وصلتك.');expect(result?.read_at).toBe('2026-11-19T01:00:00Z');expect(result?.action_url).toBeUndefined();
  });
  it.each(['notification','markRead'] as const)('does not invent a notification for an empty %s response', operation => {
    const received=vi.fn();api[operation]('82').subscribe(received);
    http.expectOne(url(operation==='notification'?'notifications/82':'notifications/82/mark-as-read')).flush({success:true,statusCode:200,data:null});
    expect(received).toHaveBeenCalledTimes(1);expect(received).toHaveBeenCalledWith(undefined);
  });
});
