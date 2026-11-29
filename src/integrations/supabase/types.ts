export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      element_sends: {
        Row: {
          amount: number
          element_id: string
          id: string
          space_id: string
          user_id: string
        }
        Insert: {
          amount?: number
          element_id: string
          id?: string
          space_id: string
          user_id?: string
        }
        Update: {
          amount?: number
          element_id?: string
          id?: string
          space_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "element_sends_element_id_fkey"
            columns: ["element_id"]
            isOneToOne: false
            referencedRelation: "elements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "element_sends_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      elements: {
        Row: {
          bed_channel: string | null
          binaural_mode: string
          colour: string
          diffuse: number
          fx: Json
          gain_db: number
          id: string
          inserts: Json
          keep_in_mains: boolean
          kind: string
          linked_element_id: string | null
          mode: string
          mute: boolean
          name: string
          size: number
          solo: boolean
          song_id: string
          sort_order: number
          speaker_levels: Json
          stem_channel: string
          stem_id: string | null
          sub_send: number
          user_id: string
          x: number
          y: number
          z: number
        }
        Insert: {
          bed_channel?: string | null
          binaural_mode?: string
          colour?: string
          diffuse?: number
          fx?: Json
          gain_db?: number
          id?: string
          inserts?: Json
          keep_in_mains?: boolean
          kind?: string
          linked_element_id?: string | null
          mode?: string
          mute?: boolean
          name: string
          size?: number
          solo?: boolean
          song_id: string
          sort_order?: number
          speaker_levels?: Json
          stem_channel?: string
          stem_id?: string | null
          sub_send?: number
          user_id?: string
          x?: number
          y?: number
          z?: number
        }
        Update: {
          bed_channel?: string | null
          binaural_mode?: string
          colour?: string
          diffuse?: number
          fx?: Json
          gain_db?: number
          id?: string
          inserts?: Json
          keep_in_mains?: boolean
          kind?: string
          linked_element_id?: string | null
          mode?: string
          mute?: boolean
          name?: string
          size?: number
          solo?: boolean
          song_id?: string
          sort_order?: number
          speaker_levels?: Json
          stem_channel?: string
          stem_id?: string | null
          sub_send?: number
          user_id?: string
          x?: number
          y?: number
          z?: number
        }
        Relationships: [
          {
            foreignKeyName: "elements_linked_element_id_fkey"
            columns: ["linked_element_id"]
            isOneToOne: false
            referencedRelation: "elements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "elements_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "elements_stem_id_fkey"
            columns: ["stem_id"]
            isOneToOne: false
            referencedRelation: "stems"
            referencedColumns: ["id"]
          },
        ]
      }
      job_logs: {
        Row: {
          at: string
          id: number
          job_id: string
          level: string
          line: string
          user_id: string
        }
        Insert: {
          at?: string
          id?: never
          job_id: string
          level?: string
          line: string
          user_id?: string
        }
        Update: {
          at?: string
          id?: never
          job_id?: string
          level?: string
          line?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_logs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_outputs: {
        Row: {
          bytes: number | null
          created_at: string
          id: string
          job_id: string
          kind: string
          local_path: string
          storage_path: string | null
          user_id: string
        }
        Insert: {
          bytes?: number | null
          created_at?: string
          id?: string
          job_id: string
          kind: string
          local_path: string
          storage_path?: string | null
          user_id?: string
        }
        Update: {
          bytes?: number | null
          created_at?: string
          id?: string
          job_id?: string
          kind?: string
          local_path?: string
          storage_path?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_outputs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          claimed_by: string | null
          created_at: string
          finished_at: string | null
          id: string
          layout_snapshot: Json | null
          message: string | null
          params: Json
          progress: number
          report: Json | null
          song_id: string
          started_at: string | null
          status: string
          type: string
          user_id: string
        }
        Insert: {
          claimed_by?: string | null
          created_at?: string
          finished_at?: string | null
          id?: string
          layout_snapshot?: Json | null
          message?: string | null
          params?: Json
          progress?: number
          report?: Json | null
          song_id: string
          started_at?: string | null
          status?: string
          type: string
          user_id?: string
        }
        Update: {
          claimed_by?: string | null
          created_at?: string
          finished_at?: string | null
          id?: string
          layout_snapshot?: Json | null
          message?: string | null
          params?: Json
          progress?: number
          report?: Json | null
          song_id?: string
          started_at?: string | null
          status?: string
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "jobs_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      keyframes: {
        Row: {
          element_id: string
          gain_db: number
          id: string
          interp: string
          move_id: string | null
          size: number
          speaker_levels: Json | null
          time_s: number
          user_id: string
          x: number
          y: number
          z: number
        }
        Insert: {
          element_id: string
          gain_db: number
          id?: string
          interp?: string
          move_id?: string | null
          size: number
          speaker_levels?: Json | null
          time_s: number
          user_id?: string
          x: number
          y: number
          z: number
        }
        Update: {
          element_id?: string
          gain_db?: number
          id?: string
          interp?: string
          move_id?: string | null
          size?: number
          speaker_levels?: Json | null
          time_s?: number
          user_id?: string
          x?: number
          y?: number
          z?: number
        }
        Relationships: [
          {
            foreignKeyName: "keyframes_element_id_fkey"
            columns: ["element_id"]
            isOneToOne: false
            referencedRelation: "elements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "keyframes_move_id_fkey"
            columns: ["move_id"]
            isOneToOne: false
            referencedRelation: "moves"
            referencedColumns: ["id"]
          },
        ]
      }
      monitor_profiles: {
        Row: {
          active: boolean
          created_at: string
          id: string
          kind: string
          layout: string
          name: string
          output_map: Json
          trims: Json
          user_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          kind: string
          layout: string
          name: string
          output_map?: Json
          trims?: Json
          user_id?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          kind?: string
          layout?: string
          name?: string
          output_map?: Json
          trims?: Json
          user_id?: string
        }
        Relationships: []
      }
      moves: {
        Row: {
          depth: number
          direction: number
          end_s: number
          id: string
          params: Json
          period_bars: number
          preset: string
          song_id: string
          start_s: number
          target_id: string
          target_type: string
          user_id: string
        }
        Insert: {
          depth?: number
          direction?: number
          end_s: number
          id?: string
          params?: Json
          period_bars?: number
          preset: string
          song_id: string
          start_s: number
          target_id: string
          target_type: string
          user_id?: string
        }
        Update: {
          depth?: number
          direction?: number
          end_s?: number
          id?: string
          params?: Json
          period_bars?: number
          preset?: string
          song_id?: string
          start_s?: number
          target_id?: string
          target_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "moves_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      sections: {
        Row: {
          colour: string
          end_s: number
          id: string
          name: string
          song_id: string
          start_s: number
          user_id: string
        }
        Insert: {
          colour?: string
          end_s: number
          id?: string
          name: string
          song_id: string
          start_s: number
          user_id?: string
        }
        Update: {
          colour?: string
          end_s?: number
          id?: string
          name?: string
          song_id?: string
          start_s?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sections_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      songs: {
        Row: {
          artist: string
          bed_format: string
          bpm: number
          created_at: string
          duration_s: number | null
          id: string
          master_fx: Json
          master_inserts: Json
          output_folder: string
          sample_rate: number
          status: string
          stems_folder: string
          stereo_reference_path: string | null
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          artist?: string
          bed_format?: string
          bpm?: number
          created_at?: string
          duration_s?: number | null
          id?: string
          master_fx?: Json
          master_inserts?: Json
          output_folder?: string
          sample_rate?: number
          status?: string
          stems_folder?: string
          stereo_reference_path?: string | null
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          artist?: string
          bed_format?: string
          bpm?: number
          created_at?: string
          duration_s?: number | null
          id?: string
          master_fx?: Json
          master_inserts?: Json
          output_folder?: string
          sample_rate?: number
          status?: string
          stems_folder?: string
          stereo_reference_path?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      space_keyframes: {
        Row: {
          gain_db: number
          id: string
          interp: string
          move_id: string | null
          size: number
          space_id: string
          speaker_levels: Json | null
          time_s: number
          user_id: string
          x: number
          y: number
          z: number
        }
        Insert: {
          gain_db?: number
          id?: string
          interp?: string
          move_id?: string | null
          size?: number
          space_id: string
          speaker_levels?: Json | null
          time_s: number
          user_id?: string
          x?: number
          y?: number
          z?: number
        }
        Update: {
          gain_db?: number
          id?: string
          interp?: string
          move_id?: string | null
          size?: number
          space_id?: string
          speaker_levels?: Json | null
          time_s?: number
          user_id?: string
          x?: number
          y?: number
          z?: number
        }
        Relationships: [
          {
            foreignKeyName: "space_keyframes_move_fk"
            columns: ["move_id"]
            isOneToOne: false
            referencedRelation: "moves"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "space_keyframes_space_id_fkey"
            columns: ["space_id"]
            isOneToOne: false
            referencedRelation: "spaces"
            referencedColumns: ["id"]
          },
        ]
      }
      spaces: {
        Row: {
          colour: string
          gain_db: number
          id: string
          inserts: Json
          mute: boolean
          name: string
          params: Json
          plugin_id: string
          song_id: string
          sort_order: number
          speaker_levels: Json
          tail_travel: number
          user_id: string
        }
        Insert: {
          colour?: string
          gain_db?: number
          id?: string
          inserts?: Json
          mute?: boolean
          name: string
          params?: Json
          plugin_id?: string
          song_id: string
          sort_order?: number
          speaker_levels?: Json
          tail_travel?: number
          user_id?: string
        }
        Update: {
          colour?: string
          gain_db?: number
          id?: string
          inserts?: Json
          mute?: boolean
          name?: string
          params?: Json
          plugin_id?: string
          song_id?: string
          sort_order?: number
          speaker_levels?: Json
          tail_travel?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "spaces_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      stems: {
        Row: {
          bit_depth: number | null
          channels: number
          duration_s: number | null
          file_name: string
          file_path: string
          id: string
          lufs_i: number | null
          peak_dbfs: number | null
          proxy_path: string | null
          sample_rate: number | null
          song_id: string
          sort_order: number
          user_id: string
          waveform_peaks: Json | null
        }
        Insert: {
          bit_depth?: number | null
          channels?: number
          duration_s?: number | null
          file_name: string
          file_path?: string
          id?: string
          lufs_i?: number | null
          peak_dbfs?: number | null
          proxy_path?: string | null
          sample_rate?: number | null
          song_id: string
          sort_order?: number
          user_id?: string
          waveform_peaks?: Json | null
        }
        Update: {
          bit_depth?: number | null
          channels?: number
          duration_s?: number | null
          file_name?: string
          file_path?: string
          id?: string
          lufs_i?: number | null
          peak_dbfs?: number | null
          proxy_path?: string | null
          sample_rate?: number | null
          song_id?: string
          sort_order?: number
          user_id?: string
          waveform_peaks?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "stems_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      templates: {
        Row: {
          created_at: string
          id: string
          name: string
          rules: Json
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          rules?: Json
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          rules?: Json
          user_id?: string
        }
        Relationships: []
      }
      worker_tokens: {
        Row: {
          created_at: string
          id: string
          last_used_at: string | null
          name: string
          revoked_at: string | null
          token_hash: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          last_used_at?: string | null
          name: string
          revoked_at?: string | null
          token_hash: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          last_used_at?: string | null
          name?: string
          revoked_at?: string | null
          token_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      workers: {
        Row: {
          capabilities: Json
          id: string
          last_seen_at: string
          name: string
          user_id: string
          version: string | null
        }
        Insert: {
          capabilities?: Json
          id?: string
          last_seen_at?: string
          name: string
          user_id?: string
          version?: string | null
        }
        Update: {
          capabilities?: Json
          id?: string
          last_seen_at?: string
          name?: string
          user_id?: string
          version?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_job: {
        Args: { _types: string[]; _user_id: string; _worker: string }
        Returns: {
          claimed_by: string | null
          created_at: string
          finished_at: string | null
          id: string
          layout_snapshot: Json | null
          message: string | null
          params: Json
          progress: number
          report: Json | null
          song_id: string
          started_at: string | null
          status: string
          type: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
