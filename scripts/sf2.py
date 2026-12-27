"""Minimal SoundFont 2 reader: presets -> zones with resolved generators."""
import struct, mmap, collections
GEN = {0:'startAddrsOffset',1:'endAddrsOffset',2:'startloopAddrsOffset',3:'endloopAddrsOffset',4:'startAddrsCoarseOffset',
5:'modLfoToPitch',6:'vibLfoToPitch',7:'modEnvToPitch',8:'initialFilterFc',9:'initialFilterQ',10:'modLfoToFilterFc',11:'modEnvToFilterFc',
12:'endAddrsCoarseOffset',13:'modLfoToVolume',15:'chorus',16:'reverb',17:'pan',21:'delayModLFO',22:'freqModLFO',23:'delayVibLFO',24:'freqVibLFO',
25:'delayModEnv',26:'attackModEnv',27:'holdModEnv',28:'decayModEnv',29:'sustainModEnv',30:'releaseModEnv',33:'delayVolEnv',34:'attackVolEnv',35:'holdVolEnv',
36:'decayVolEnv',37:'sustainVolEnv',38:'releaseVolEnv',39:'keynumToVolEnvHold',40:'keynumToVolEnvDecay',41:'instrument',43:'keyRange',44:'velRange',
45:'startloopAddrsCoarseOffset',46:'keynum',47:'velocity',48:'initialAttenuation',50:'endloopAddrsCoarseOffset',51:'coarseTune',52:'fineTune',53:'sampleID',54:'sampleModes',
56:'scaleTuning',57:'exclusiveClass',58:'overridingRootKey'}
class SF2:
    def __init__(self, path):
        self.f = open(path,'rb'); self.m = mmap.mmap(self.f.fileno(),0,access=mmap.ACCESS_READ)
        self.chunks = {}
        self._walk(12, len(self.m))
        g = self.chunks
        self.phdr = [struct.unpack('<20sHHHIII', self.m[o:o+38]) for o in range(g['phdr'][0], g['phdr'][0]+g['phdr'][1],38)]
        self.pbag = self._recs('pbag','<HH'); self.pgen = self._recs('pgen','<HH')
        self.inst = [struct.unpack('<20sH', self.m[o:o+22]) for o in range(g['inst'][0], g['inst'][0]+g['inst'][1],22)]
        self.ibag = self._recs('ibag','<HH'); self.igen = self._recs('igen','<HH')
        self.shdr = [struct.unpack('<20sIIIIIBbHH', self.m[o:o+46]) for o in range(g['shdr'][0], g['shdr'][0]+g['shdr'][1],46)]
        self.smpl = g['smpl'][0]; self.sm24 = g.get('sm24',(None,0))[0]
    def _recs(self,k,fmt):
        o,s = self.chunks[k]; n = struct.calcsize(fmt)
        return [struct.unpack(fmt,self.m[i:i+n]) for i in range(o,o+s,n)]
    def _walk(self, pos, end):
        while pos < end-8:
            cid = self.m[pos:pos+4].decode('latin1'); size = struct.unpack('<I', self.m[pos+4:pos+8])[0]
            if cid == 'LIST': self._walk(pos+12, pos+8+size)
            else: self.chunks[cid] = (pos+8,size)
            pos += 8+size+(size&1)
    @staticmethod
    def _gens(gens):
        d = {}
        for op,amt in gens:
            n = GEN.get(op)
            if not n: continue
            if n in ('keyRange','velRange'): d[n] = (amt & 255, amt >> 8)
            elif n in ('instrument','sampleID','sampleModes','overridingRootKey','keynum','velocity','exclusiveClass'): d[n] = amt if not (n=='overridingRootKey' and amt==65535) else None
            else: d[n] = amt-65536 if amt>32767 else amt
        return d
    def presets(self):
        return sorted([(p[2],p[1],p[0].split(b'\0')[0].decode('latin1'),i) for i,p in enumerate(self.phdr[:-1])])
    def zones(self, pidx):
        """resolved list of (gens, sample header idx)"""
        out=[]; b0,b1 = self.phdr[pidx][3], self.phdr[pidx+1][3]
        pglobal={}
        for bi in range(b0,b1):
            pg = self._gens(self.pgen[self.pbag[bi][0]:self.pbag[bi+1][0]])
            if 'instrument' not in pg:
                if bi==b0: pglobal=pg
                continue
            P = {**pglobal, **pg}; ii = P.pop('instrument')
            ib0,ib1 = self.inst[ii][1], self.inst[ii+1][1]; iglobal={}
            for ib in range(ib0,ib1):
                ig = self._gens(self.igen[self.ibag[ib][0]:self.ibag[ib+1][0]])
                if 'sampleID' not in ig:
                    if ib==ib0: iglobal=ig
                    continue
                Z = {**iglobal, **ig}
                kr = Z.get('keyRange',(0,127)); pk = P.get('keyRange',(0,127)); vr = Z.get('velRange',(0,127)); pv = P.get('velRange',(0,127))
                k = (max(kr[0],pk[0]),min(kr[1],pk[1])); v=(max(vr[0],pv[0]),min(vr[1],pv[1]))
                if k[0]>k[1] or v[0]>v[1]: continue
                R = dict(Z); 
                for n,a in P.items():
                    if n in ('keyRange','velRange'): continue
                    R[n] = R.get(n, {'initialFilterFc':13500,'sustainVolEnv':0,'scaleTuning':100}.get(n, -12000 if n.endswith('Env') and not n.startswith('sustain') and not n.startswith('modEnv') else 0)) + a
                R['keyRange']=k; R['velRange']=v; R['inst']=self.inst[ii][0].split(b'\0')[0].decode('latin1')
                out.append(R)
        return out
    def sample(self, sid):
        n,st,en,ls,le,sr,root,corr,link,typ = self.shdr[sid]
        return dict(name=n.split(b'\0')[0].decode('latin1'),start=st,end=en,ls=ls,le=le,sr=sr,root=root,corr=corr,link=link,type=typ)
    def pcm(self, start, end):
        import numpy as np
        a = np.frombuffer(self.m[self.smpl+start*2:self.smpl+end*2], dtype='<i2').astype('float64')
        if self.sm24:
            lo = np.frombuffer(self.m[self.sm24+start:self.sm24+end], dtype='u1').astype('float64'); a = a + lo/256.0
        return a/32768.0
