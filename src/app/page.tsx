
'use client';

import React, { useState, useEffect, useRef } from 'react';
import { 
  Camera, Send, Smartphone, Loader2, CheckCircle2, 
  AlertCircle, History, Clock, 
  ChevronRight, Wallet,
  Image as ImageIcon, Edit3, MapPin, User as UserIcon,
  Tag, Info, ExternalLink
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { extractVoucher, ExtractVoucherOutput } from '@/ai/flows/extract-voucher-flow';
import { cn } from '@/lib/utils';
import { useFirebase } from '@/firebase/provider';
import { 
  collection, query, where, getDocs, addDoc, serverTimestamp, 
  doc, onSnapshot, updateDoc, increment, Unsubscribe 
} from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { registrarMovimiento, getGlobalConfig } from '@/lib/storage';

type AppStep = 'auth' | 'scan' | 'review' | 'awaiting_form' | 'success';
type AuthMode = 'login' | 'register' | 'pending';

export default function ValeScanApp() {
  const router = useRouter();
  const { db, isReady } = useFirebase();
  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState<AppStep>('auth');
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const [logoTaps, setLogoTaps] = useState(0);
  const [driverDoc, setDriverDoc] = useState('');
  const [driverName, setDriverName] = useState('');
  const [currentDriver, setCurrentDriver] = useState<any>(null);
  const [config, setConfig] = useState<any>({
    costo_por_vale: 500,
    url_encuesta: 'https://forms.gle/zFs9UPsMoMXndHjK7',
    form_mapping: {}
  });

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [duplicateAlert, setDuplicateAlert] = useState<{ nombre: string; fecha: string } | null>(null);
  const [voucherData, setVoucherData] = useState<ExtractVoucherOutput>({
    numeroVale: '', cliente: '', horaInicio: '', horaFinal: '',
    solicitante: '', centroCostos: '', fecha: '', area: '',
    origen: '', destino: '', placa: '', usuarioNombre: '',
    usuarioIdentificacion: '', usuarioCargo: '', conductor: '', 
    descripcionServicio: '', observaciones: '',
  });

  const [history, setHistory] = useState<any[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileGalleryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isReady || !db || !mounted) return;

    let unsubDriver: Unsubscribe | null = null;

    const init = async () => {
      try {
        const cfg = await getGlobalConfig(db);
        setConfig(cfg);

        const savedDriverStr = localStorage.getItem('valescan_current_driver');
        if (savedDriverStr) {
          const d = JSON.parse(savedDriverStr);
          unsubDriver = onSnapshot(doc(db, "conductores", d.id), (snap) => {
            if (snap.exists()) {
              const freshData = { id: snap.id, ...snap.data() };
              setCurrentDriver(freshData);
              if (freshData.status === 'aprobado') {
                setStep('scan');
                loadHistory(freshData.documento);
              } else if (freshData.status === 'rechazado') {
                setError("Acceso denegado.");
                setStep('auth');
              } else {
                setStep('auth');
                setAuthMode('pending');
              }
            }
          });
        }
      } catch (err) {
        console.error("Initialization error:", err);
      }
    };

    init();
    return () => {
      if (unsubDriver) unsubDriver();
    };
  }, [isReady, db, mounted]);

  const loadHistory = async (docStr: string) => {
    if (!db) return;
    try {
      const q = query(collection(db, "vales"), where("conductorDoc", "==", docStr));
      const snapshot = await getDocs(q);
      const vales = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      vales.sort((a: any, b: any) => {
        const timeA = a.fechaRegistro?.toMillis?.() || 0;
        const timeB = b.fechaRegistro?.toMillis?.() || 0;
        return timeB - timeA;
      });
      setHistory(vales.slice(0, 20));
    } catch (err) { 
      console.error("History load error:", err);
    }
  };

  const handleAuth = async () => {
    if (!db) return;
    setLoading(true);
    setError(null);
    try {
      const q = query(collection(db, "conductores"), where("documento", "==", driverDoc));
      const snap = await getDocs(q);
      if (snap.empty) { 
        setAuthMode('register'); 
      } else {
        const d = { id: snap.docs[0].id, ...snap.docs[0].data() } as any;
        if (d.status === 'aprobado') {
          localStorage.setItem('valescan_current_driver', JSON.stringify(d));
          setCurrentDriver(d);
          setStep('scan');
          loadHistory(d.documento);
        } else if (d.status === 'rechazado') {
          setError("Acceso denegado por el administrador.");
        } else { 
          setAuthMode('pending'); 
        }
      }
    } catch (err: any) { 
      setError(err.message || "Error de conexión."); 
    } finally { 
      setLoading(false); 
    }
  };

  const handleRegister = async () => {
    if (!db) return;
    setLoading(true);
    setError(null);
    try {
      await addDoc(collection(db, "conductores"), {
        nombre: driverName, documento: driverDoc, status: 'pendiente', 
        saldo: 0, fechaRegistro: serverTimestamp()
      });
      setAuthMode('pending');
    } catch (err: any) { 
      setError("Error al registrar conductor."); 
    } finally { 
      setLoading(false); 
    }
  };

  const processFile = async (file: File) => {
    if (!currentDriver || (currentDriver.saldo || 0) < config.costo_por_vale) {
      alert(`Saldo insuficiente ($${currentDriver.saldo || 0}). Contacta con administración.`);
      return;
    }
    setLoading(true);
    setError(null);
    const reader = new FileReader();
    reader.onload = async (e) => {
      let base64 = e.target?.result as string;
      if (!base64.startsWith('data:image/')) {
        const type = file.type || 'image/jpeg';
        base64 = `data:${type};base64,${base64.split(',')[1] || base64}`;
      }
      setPreviewUrl(base64);
      try {
        const result = await extractVoucher(base64);
        setVoucherData({ ...result, conductor: currentDriver.nombre });
        
        if (db) {
          const qDup = query(collection(db, "vales"), where("numeroVale", "==", result.numeroVale));
          const snapDup = await getDocs(qDup);
          if (!snapDup.empty) {
            const d = snapDup.docs[0].data();
            setDuplicateAlert({ 
              nombre: d.conductorNombre || 'Otro conductor', 
              fecha: d.fechaRegistro?.toDate?.().toLocaleString() || 'Desconocida'
            });
          } else { 
            setDuplicateAlert(null); 
          }
        }
        setStep('review');
      } catch (err: any) { 
        setError("Error de IA. Intenta con una foto más clara.");
        setStep('review'); 
      } finally { 
        setLoading(false); 
      }
    };
    reader.readAsDataURL(file);
  };

  const getPreFilledUrl = () => {
    if (!config.url_encuesta) return '#';
    
    let baseUrl = config.url_encuesta;
    if (baseUrl.includes('/viewform')) {
      baseUrl = baseUrl.replace('/viewform', '/viewform');
    }
    
    const params = new URLSearchParams();
    Object.keys(voucherData).forEach(key => {
      const entryId = config.form_mapping[key];
      if (entryId) {
        params.append(entryId, (voucherData as any)[key] || '');
      }
    });

    const finalUrl = baseUrl.includes('?') 
      ? `${baseUrl}&${params.toString()}` 
      : `${baseUrl}?${params.toString()}`;
    
    return finalUrl;
  };

  const handleFinalConfirm = async () => {
    if (!db || !currentDriver) return;
    setLoading(true);
    try {
      // 1. Registrar localmente en Firestore
      await addDoc(collection(db, "vales"), {
        ...voucherData,
        conductorNombre: currentDriver.nombre,
        conductorDoc: currentDriver.documento,
        fechaRegistro: serverTimestamp()
      });

      // 2. Descontar saldo
      const driverRef = doc(db, "conductores", currentDriver.id);
      await updateDoc(driverRef, {
        saldo: increment(-config.costo_por_vale)
      });

      // 3. Registrar movimiento de saldo
      await registrarMovimiento(db, {
        conductorDoc: currentDriver.documento,
        tipo: "descuento",
        monto: config.costo_por_vale,
        detalle: `Vale #${voucherData.numeroVale}`
      });

      // 4. Abrir Google Forms pre-llenado
      const preFilledUrl = getPreFilledUrl();
      window.open(preFilledUrl, '_blank');

      await loadHistory(currentDriver.documento);
      setStep('success');
    } catch (err) {
      alert("Error al registrar el vale.");
    } finally {
      setLoading(false);
    }
  };

  if (!mounted) return null;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      <header className="h-16 px-4 flex items-center justify-between border-b border-slate-800 bg-slate-950/80 backdrop-blur-xl sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div onClick={() => setLogoTaps(prev => prev + 1 >= 3 ? (router.push('/admin'), 0) : prev + 1)} 
               className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center shadow-lg cursor-pointer">
            <Smartphone className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-black tracking-tight uppercase italic leading-none">ValeScan</h1>
            <span className="text-[9px] text-blue-500 font-bold uppercase">Transnova Plus</span>
          </div>
        </div>
        {step !== 'auth' && currentDriver && (
          <div className="flex items-center gap-3 bg-slate-900/50 px-3 py-1.5 rounded-full border border-slate-800">
            <div className="text-right">
              <p className="text-[8px] font-black uppercase text-slate-500">Mi Saldo</p>
              <p className={cn("text-xs font-black", (currentDriver.saldo || 0) < config.costo_por_vale ? "text-red-500" : "text-green-500")}>
                ${currentDriver.saldo || 0}
              </p>
            </div>
            <Wallet className="w-4 h-4 text-blue-500" />
          </div>
        )}
      </header>

      <div className="flex-1 p-4 max-w-2xl mx-auto w-full">
        {error && <div className="mb-4 p-3 bg-red-500/10 border border-red-500/50 text-red-500 rounded-xl text-[10px] font-bold text-center">{error}</div>}

        {step === 'auth' && (
          <div className="py-12 flex flex-col items-center">
            <div className="w-20 h-20 bg-blue-600/10 rounded-full flex items-center justify-center mb-8"><Smartphone className="w-10 h-10 text-blue-500" /></div>
            {authMode === 'login' ? (
              <Card className="w-full bg-slate-900 border-slate-800">
                <CardHeader><CardTitle className="text-xl font-black text-center uppercase italic">Ingreso Conductor</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <Input type="number" placeholder="Documento" value={driverDoc} onChange={(e) => setDriverDoc(e.target.value)} className="h-14 text-xl text-center font-bold" />
                  <Button onClick={handleAuth} disabled={loading} className="w-full h-14 bg-blue-600 font-black italic uppercase">ENTRAR</Button>
                  <Button variant="link" onClick={() => setAuthMode('register')} className="w-full text-slate-500 text-xs uppercase font-bold">Registro</Button>
                </CardContent>
              </Card>
            ) : authMode === 'register' ? (
              <Card className="w-full bg-slate-900 border-slate-800">
                <CardHeader><CardTitle className="text-center font-black uppercase italic">REGISTRO</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <Input placeholder="Nombre Completo" value={driverName} onChange={(e) => setDriverName(e.target.value)} />
                  <Input type="number" placeholder="Documento" value={driverDoc} onChange={(e) => setDriverDoc(e.target.value)} />
                  <Button onClick={handleRegister} disabled={loading} className="w-full h-14 bg-green-600 font-black italic uppercase">SOLICITAR ACCESO</Button>
                  <Button variant="link" onClick={() => setAuthMode('login')} className="w-full text-slate-500 uppercase font-bold text-xs">Ya tengo cuenta</Button>
                </CardContent>
              </Card>
            ) : (
              <div className="text-center p-8 border-2 border-dashed border-slate-800 rounded-3xl">
                <Clock className="w-12 h-12 text-amber-500 mx-auto mb-4" />
                <h3 className="text-xl font-bold uppercase italic">Acceso Pendiente</h3>
                <p className="text-slate-500 text-xs uppercase font-bold mt-2 italic">Espera a que administración apruebe tu cuenta</p>
              </div>
            )}
          </div>
        )}

        {step === 'scan' && (
          <Tabs defaultValue="scanner" className="w-full">
            <TabsList className="grid w-full grid-cols-2 bg-slate-900 mb-6">
              <TabsTrigger value="scanner" className="font-bold uppercase italic"><Camera className="w-4 h-4 mr-2"/> Escáner</TabsTrigger>
              <TabsTrigger value="history" className="font-bold uppercase italic"><History className="w-4 h-4 mr-2"/> Mis Vales</TabsTrigger>
            </TabsList>
            
            <TabsContent value="scanner">
              {(currentDriver?.saldo || 0) < config.costo_por_vale ? (
                <div className="p-8 border-2 border-dashed border-red-500/30 rounded-[2.5rem] bg-red-500/5 text-center space-y-4">
                  <AlertCircle className="w-16 h-16 text-red-500 mx-auto" />
                  <h2 className="text-2xl font-black italic uppercase text-red-500">Saldo Insuficiente</h2>
                  <p className="text-slate-400 text-sm">Tu saldo actual es ${currentDriver?.saldo || 0}. El costo por procesamiento es de ${config.costo_por_vale}. Contacta con administración para recargar.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="w-full aspect-[4/5] rounded-[2.5rem] border-2 border-dashed border-slate-800 bg-slate-900/30 flex flex-col items-center justify-center cursor-pointer hover:border-blue-500 transition-colors"
                       onClick={() => fileInputRef.current?.click()}>
                    <Camera className="w-16 h-16 text-blue-500 mb-4" />
                    <h2 className="text-2xl font-black italic uppercase">Tomar Foto</h2>
                    <input type="file" accept="image/*" capture="environment" className="hidden" ref={fileInputRef} onChange={(e) => e.target.files?.[0] && processFile(e.target.files[0])} />
                  </div>
                  <Button variant="outline" className="w-full h-16 rounded-2xl border-slate-800 bg-slate-900/50 font-black italic uppercase" onClick={() => fileGalleryRef.current?.click()}>
                    <ImageIcon className="w-5 h-5 mr-2" /> Seleccionar de Galería
                    <input type="file" accept="image/*" className="hidden" ref={fileGalleryRef} onChange={(e) => e.target.files?.[0] && processFile(e.target.files[0])} />
                  </Button>
                </div>
              )}
            </TabsContent>

            <TabsContent value="history" className="space-y-4">
              <div className="space-y-2">
                {history.length === 0 ? (
                  <div className="py-20 text-center text-slate-600 font-bold uppercase italic text-xs">No hay vales registrados</div>
                ) : history.map(v => (
                  <div key={v.id} className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-black text-blue-400">VALE #{v.numeroVale}</p>
                      <p className="text-[10px] text-slate-500">{v.cliente} • {v.fecha}</p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-700" />
                  </div>
                ))}
              </div>
            </TabsContent>
          </Tabs>
        )}

        {loading && <div className="py-20 text-center"><Loader2 className="w-12 h-12 animate-spin text-blue-500 mx-auto" /></div>}

        {step === 'review' && !loading && (
          <div className="space-y-6 pb-24">
            {duplicateAlert && (
              <div className="bg-red-600/20 border border-red-600 p-4 rounded-2xl flex items-start gap-3">
                <AlertCircle className="text-red-600 w-5 h-5" />
                <div>
                  <p className="text-red-500 font-black uppercase text-xs">VALE POSIBLEMENTE DUPLICADO</p>
                  <p className="text-[10px] text-red-300">Este número de vale ya fue registrado por {duplicateAlert.nombre} el {duplicateAlert.fecha}.</p>
                </div>
              </div>
            )}
            <Card className="bg-slate-900 border-slate-800">
              <CardHeader className="p-4 border-b border-slate-800 flex flex-row items-center justify-between">
                <CardTitle className="text-sm font-black uppercase italic">Revisión de Extracción</CardTitle>
                <Badge variant="outline" className="text-[9px] uppercase">IA Multimodal</Badge>
              </CardHeader>
              <CardContent className="p-4 space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-blue-500 mb-2">
                    <Info className="w-3 h-3" />
                    <span className="text-[9px] font-black uppercase">Información del Vale</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Nº Vale</Label><Input value={voucherData.numeroVale} onChange={(e) => setVoucherData({...voucherData, numeroVale: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Fecha</Label><Input value={voucherData.fecha} onChange={(e) => setVoucherData({...voucherData, fecha: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Hora Inicio</Label><Input value={voucherData.horaInicio} onChange={(e) => setVoucherData({...voucherData, horaInicio: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Hora Final</Label><Input value={voucherData.horaFinal} onChange={(e) => setVoucherData({...voucherData, horaFinal: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-green-500 mb-2">
                    <Tag className="w-3 h-3" />
                    <span className="text-[9px] font-black uppercase">Cliente y Costos</span>
                  </div>
                  <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Cliente</Label><Input value={voucherData.cliente} onChange={(e) => setVoucherData({...voucherData, cliente: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Solicitante</Label><Input value={voucherData.solicitante} onChange={(e) => setVoucherData({...voucherData, solicitante: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">C. Costos</Label><Input value={voucherData.centroCostos} onChange={(e) => setVoucherData({...voucherData, centroCostos: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                  </div>
                  <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Área</Label><Input value={voucherData.area} onChange={(e) => setVoucherData({...voucherData, area: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                </div>

                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-amber-500 mb-2">
                    <MapPin className="w-3 h-3" />
                    <span className="text-[9px] font-black uppercase">Recorrido y Vehículo</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Origen</Label><Input value={voucherData.origen} onChange={(e) => setVoucherData({...voucherData, origen: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Destino</Label><Input value={voucherData.destino} onChange={(e) => setVoucherData({...voucherData, destino: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Placa Vehículo</Label><Input value={voucherData.placa} onChange={(e) => setVoucherData({...voucherData, placa: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Conductor</Label><Input value={voucherData.conductor} onChange={(e) => setVoucherData({...voucherData, conductor: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-purple-500 mb-2">
                    <UserIcon className="w-3 h-3" />
                    <span className="text-[9px] font-black uppercase">Pasajero</span>
                  </div>
                  <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Nombre Pasajero</Label><Input value={voucherData.usuarioNombre} onChange={(e) => setVoucherData({...voucherData, usuarioNombre: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Identificación</Label><Input value={voucherData.usuarioIdentificacion} onChange={(e) => setVoucherData({...voucherData, usuarioIdentificacion: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                    <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Cargo Pasajero</Label><Input value={voucherData.usuarioCargo} onChange={(e) => setVoucherData({...voucherData, usuarioCargo: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-slate-400 mb-2">
                    <Edit3 className="w-3 h-3" />
                    <span className="text-[9px] font-black uppercase">Detalles del Servicio</span>
                  </div>
                  <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Descripción Ruta</Label><Input value={voucherData.descripcionServicio} onChange={(e) => setVoucherData({...voucherData, descripcionServicio: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                  <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-slate-500">Observaciones</Label><Input value={voucherData.observaciones} onChange={(e) => setVoucherData({...voucherData, observaciones: e.target.value})} className="bg-slate-950 text-xs h-8" /></div>
                </div>
              </CardContent>
            </Card>
            <div className="fixed bottom-0 left-0 right-0 p-4 bg-slate-950/90 border-t border-slate-800 flex gap-3 backdrop-blur-md z-40">
              <Button variant="outline" onClick={() => setStep('scan')} className="flex-1 h-14 font-black uppercase">Volver</Button>
              <Button disabled={!!duplicateAlert} onClick={() => setStep('awaiting_form')} className="flex-[2] h-14 bg-blue-600 font-black text-lg italic uppercase">Continuar</Button>
            </div>
          </div>
        )}

        {step === 'awaiting_form' && (
          <div className="py-12 flex flex-col items-center text-center gap-8">
            <div className="w-20 h-20 bg-blue-600/10 rounded-full flex items-center justify-center animate-pulse"><Send className="w-10 h-10 text-blue-500" /></div>
            <div>
              <h2 className="text-xl font-black italic uppercase">Confirmación Final</h2>
              <p className="text-slate-400 text-xs mt-2 italic">Se abrirá el formulario de Google con los datos pre-llenados. Recuerda darle al botón "Enviar" en Google Forms para finalizar.</p>
            </div>
            <div className="w-full space-y-3">
              <Button onClick={handleFinalConfirm} disabled={loading} className="w-full h-16 bg-green-600 font-black text-lg italic uppercase flex items-center justify-center gap-2">
                ABRIR FORMULARIO <ExternalLink className="w-5 h-5" />
              </Button>
              <Button variant="ghost" onClick={() => setStep('review')} className="w-full text-slate-500 uppercase font-bold text-[10px]">No, revisar datos otra vez</Button>
            </div>
          </div>
        )}

        {step === 'success' && (
          <div className="py-20 flex flex-col items-center text-center gap-6">
            <div className="w-20 h-20 bg-green-500/10 rounded-full flex items-center justify-center text-green-500"><CheckCircle2 className="w-12 h-12" /></div>
            <h2 className="text-2xl font-black italic uppercase">¡LISTO!</h2>
            <p className="text-slate-400 text-sm italic">Vale guardado localmente y formulario abierto. No olvides enviarlo en la pestaña de Google Forms.</p>
            <Button onClick={() => setStep('scan')} className="w-full h-14 bg-white text-slate-950 font-black italic rounded-2xl uppercase">Procesar otro vale</Button>
          </div>
        )}
      </div>
    </main>
  );
}
